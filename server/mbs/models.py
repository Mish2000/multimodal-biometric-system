"""The tables of the two databases (docs/specification.md, section 4; H3, H12, H14).

The databases share no key: only the sealed identity link in the accounts database leads to a subject
in the biometric one. The biometric database names people only by random subject identifiers and keeps
no creation time for them, so its rows cannot be matched to accounts by when they were made.
"""

from __future__ import annotations

import struct
import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    SmallInteger,
    String,
    UniqueConstraint,
    Uuid,
    cast,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql.base import ischema_names
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import UserDefinedType

USER, ADMIN = "user", "admin"
ACTIVE, DISABLED = "active", "disabled"
THEMES = ("system", "light", "dark")  # the account's look: Windows' setting, light or dark (H24)
LANGUAGES = ("en", "he")  # the client's language: English, the default, or Hebrew (H31)
SMS, EMAIL = "sms", "email"  # where a link to reset a password is sent (H32)


class Vector(UserDefinedType):
    """pgvector's `vector`, of any length (face and voice embeddings, H14); no Python package is needed for it.
    Python sees a list of floats; PostgreSQL gets pgvector's text form, cast to the type. Nine significant
    digits carry a float32 value exactly, and pgvector stores float32 (H48)."""

    cache_ok = True

    def get_col_spec(self, **kw) -> str:
        return "vector"

    def bind_expression(self, bindvalue):
        return cast(bindvalue, self)

    def bind_processor(self, dialect):
        return lambda value: None if value is None else vector_text(value)

    def result_processor(self, dialect, coltype):
        return lambda value: None if value is None else vector_values(value)


def vector_text(values) -> str:
    """pgvector's text form of an embedding, as float32 values."""
    return "[" + ",".join(format(float(v), ".9g") for v in values) + "]"


def vector_values(stored: str) -> list[float]:
    """pgvector's text form back to its float32 values; pgvector writes the shortest text of each."""
    parts = stored.strip("[]").split(",")
    return list(struct.unpack(f"<{len(parts)}f", struct.pack(f"<{len(parts)}f", *map(float, parts))))


ischema_names["vector"] = Vector  # so that reading the schema back knows the type too


class AccountsBase(DeclarativeBase):
    pass


class BiometricBase(DeclarativeBase):
    pass


class Account(AccountsBase):
    """A user account (registered with the national ID) or a separate administrator account (H12)."""

    __tablename__ = "account"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'admin')", name="account_role"),
        CheckConstraint("status IN ('active', 'disabled')", name="account_status"),
        CheckConstraint("theme IN ('system', 'light', 'dark')", name="account_theme"),
        CheckConstraint("language IN ('en', 'he')", name="account_language"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    username: Mapped[str] = mapped_column(String(32))
    username_key: Mapped[str] = mapped_column(String(32), unique=True)  # case-folded, for uniqueness and sign-in
    email: Mapped[str] = mapped_column(String(254))
    email_key: Mapped[str] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(16), unique=True)  # E.164; user accounts only (H29)
    password_hash: Mapped[str] = mapped_column(String(200))  # Argon2id, PHC string
    role: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(8))
    must_change_password: Mapped[bool] = mapped_column(Boolean)
    theme: Mapped[str] = mapped_column(String(8), server_default="system")
    language: Mapped[str] = mapped_column(String(2), server_default="en")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class IdentityLink(AccountsBase):
    """Only for user accounts: the national ID's HMAC and the sealed subject identifier (H3)."""

    __tablename__ = "identity_link"

    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("account.id", ondelete="CASCADE"), primary_key=True)
    national_id_hmac: Mapped[bytes] = mapped_column(LargeBinary(32), unique=True)
    subject: Mapped[bytes] = mapped_column(LargeBinary)


class Session(AccountsBase):
    """A sign-in: the token itself is never stored, only its SHA-256 (H14)."""

    __tablename__ = "session"

    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), primary_key=True)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("account.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PasswordReset(AccountsBase):
    """A link that lets a signed-out account choose a new password (H32). As with sessions, only the
    token's SHA-256 is stored; a link works once, for 30 minutes, and only an account's newest one works."""

    __tablename__ = "password_reset"
    __table_args__ = (CheckConstraint("channel IN ('sms', 'email')", name="password_reset_channel"),)

    token_hash: Mapped[bytes] = mapped_column(LargeBinary(32), primary_key=True)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("account.id", ondelete="CASCADE"), index=True)
    channel: Mapped[str] = mapped_column(String(8))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AuditEntry(AccountsBase):
    """An administrative change (H12). The table only takes inserts: a trigger refuses updates,
    deletes and truncation."""

    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    administrator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("account.id"))
    action: Mapped[str] = mapped_column(String(40))
    target: Mapped[str] = mapped_column(String(200))
    # H63: what a change changed, when its target alone does not say it: a threshold's earlier and new values, whether
    # it is provisional, and where it comes from. Null for the other actions.
    detail: Mapped[dict | None] = mapped_column(JSONB)


class Subject(BiometricBase):
    """A person in the biometric database: a random identifier and nothing else (H3)."""

    __tablename__ = "subject"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)


class Algorithm(BiometricBase):
    """A method and its threshold (H16): a comparison is accepted when its score is above the threshold."""

    __tablename__ = "algorithm"
    __table_args__ = (
        CheckConstraint("modality IN ('fingerprint', 'face', 'voice')", name="algorithm_modality"),
    )

    code: Mapped[str] = mapped_column(String(32), primary_key=True)
    modality: Mapped[str] = mapped_column(String(12))
    version: Mapped[str] = mapped_column(String(64))
    threshold: Mapped[float] = mapped_column(Double)
    threshold_provisional: Mapped[bool] = mapped_column(Boolean)
    threshold_origin: Mapped[str] = mapped_column(String(120))
    threshold_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


def threshold_of(algorithm: Algorithm) -> float:
    """The threshold a method decides by (H16); since H60 every method has one."""
    return algorithm.threshold


def threshold_changed(algorithm: Algorithm) -> str | None:
    """When an administrator last set the method's threshold (H63), in UTC; null while it is the one installed with it."""
    changed = algorithm.threshold_changed_at
    return None if changed is None else changed.astimezone(UTC).isoformat()


class Enrolment(BiometricBase):
    """One finger, the face or the voice of one subject (H6, H15). A new enrolment of the same finger replaces
    the old one, which stays with its findings (replaced_at)."""

    __tablename__ = "enrolment"
    __table_args__ = (
        CheckConstraint("modality IN ('fingerprint', 'face', 'voice')", name="enrolment_modality"),
        CheckConstraint("(modality = 'fingerprint') = (finger IS NOT NULL) AND (finger IS NULL OR finger BETWEEN 1 AND 10)",
                        name="enrolment_finger"),
        # One current enrolment per subject, modality and finger; face and voice have no finger.
        Index("enrolment_current", "subject_id", "modality", "finger", unique=True,
              postgresql_where=text("replaced_at IS NULL"), postgresql_nulls_not_distinct=True),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    subject_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subject.id"), index=True)
    modality: Mapped[str] = mapped_column(String(12))
    finger: Mapped[int | None] = mapped_column(SmallInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    replaced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Sample(BiometricBase):
    """A finding: one raw capture, sealed (label mbs/sample/v1, bound to the sample and its subject, H25)."""

    __tablename__ = "sample"
    __table_args__ = (
        UniqueConstraint("enrolment_id", "placement", name="sample_placement"),
        CheckConstraint("placement >= 1", name="sample_placement_from_1"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    enrolment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("enrolment.id"))
    placement: Mapped[int] = mapped_column(SmallInteger)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    media_type: Mapped[str] = mapped_column(String(16))
    width: Mapped[int | None] = mapped_column(SmallInteger)
    height: Mapped[int | None] = mapped_column(SmallInteger)
    ppi: Mapped[int | None] = mapped_column(SmallInteger)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    checks: Mapped[list | None] = mapped_column(JSONB)
    data: Mapped[bytes] = mapped_column(LargeBinary)


class Template(BiometricBase):
    """What one method made of one finding (H6). Fingerprint templates are sealed (label mbs/template/v1,
    bound to the template, its subject and its algorithm, H25); face and voice keep an unsealed `embedding`
    (increments 4 and 5). Exactly one of the two is set."""

    __tablename__ = "template"
    __table_args__ = (
        UniqueConstraint("sample_id", "algorithm", name="template_per_algorithm"),
        CheckConstraint("num_nonnulls(data, embedding) = 1", name="template_one_value"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    sample_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sample.id"))
    algorithm: Mapped[str] = mapped_column(ForeignKey("algorithm.code"))
    version: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    data: Mapped[bytes | None] = mapped_column(LargeBinary)
    embedding: Mapped[object | None] = mapped_column(Vector)


def sealed_data(template: Template) -> bytes:
    """A fingerprint template's sealed value; face and voice templates hold an embedding instead (template_one_value)."""
    if template.data is None:
        raise ValueError(f"template {template.id} holds no sealed value")
    return template.data


class Attempt(BiometricBase):
    """A completed comparison (H25, H35). Its outcome is searchable; its probe is sealed to this row
    and subject. Deleting the compared enrolment also deletes its verification attempts (H35)."""

    __tablename__ = "attempt"
    __table_args__ = (
        CheckConstraint("modality IN ('fingerprint', 'face', 'voice')", name="attempt_modality"),
        CheckConstraint("mode IN ('verify', 'identify')", name="attempt_mode"),
        CheckConstraint("source IN ('device', 'file') AND (modality <> 'fingerprint' OR source = 'device')",
                        name="attempt_source"),
        CheckConstraint("(mode = 'verify' AND enrolment_id IS NOT NULL AND top_enrolment_id IS NULL AND gallery_size IS NULL)"
                        " OR (mode = 'identify' AND enrolment_id IS NULL AND gallery_size IS NOT NULL AND gallery_size >= 0)", name="attempt_target"),
        CheckConstraint("duration_ms >= 0", name="attempt_duration"),
        CheckConstraint("accepted = (score > threshold)", name="attempt_decision"),
        # H60: a comparison that is part of a combined test carries the evidence it gave, and only such a one.
        CheckConstraint("(fused_attempt_id IS NULL) = (evidence IS NULL)", name="attempt_fused"),
        # H59: only a fingerprint attempt compares an earlier attempt's capture again, never its own.
        CheckConstraint("capture_attempt_id IS NULL OR (modality = 'fingerprint' AND capture_attempt_id <> id)",
                        name="attempt_capture"),
        Index("ix_attempt_subject_at", "subject_id", "at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    subject_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subject.id"))
    modality: Mapped[str] = mapped_column(String(12))
    mode: Mapped[str] = mapped_column(String(8))
    algorithm: Mapped[str] = mapped_column(ForeignKey("algorithm.code"))
    enrolment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("enrolment.id", ondelete="CASCADE"), index=True)
    top_enrolment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("enrolment.id", ondelete="SET NULL"), index=True)
    gallery_size: Mapped[int | None] = mapped_column(Integer)
    score: Mapped[float] = mapped_column(Double)
    threshold: Mapped[float] = mapped_column(Double)
    accepted: Mapped[bool] = mapped_column(Boolean)
    duration_ms: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(String(8), server_default="device")
    probe: Mapped[bytes] = mapped_column(LargeBinary)
    # H59: the attempt that took this attempt's capture, when the capture was compared again with another method;
    # null for a new capture. The attempt keeps its own sealed copy, so deleting that one only empties the link.
    capture_attempt_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("attempt.id", ondelete="SET NULL"))
    # H60: the combined test this comparison is part of, erased with it, and the evidence (log10 of the likelihood
    # ratio, capped) it gave there; both null for a comparison of its own.
    fused_attempt_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("fused_attempt.id", ondelete="CASCADE"),
                                                               index=True)
    evidence: Mapped[float | None] = mapped_column(Double)


class FusionPolicy(BiometricBase):
    """H60: one version of the combined test's policy: the weights, the evidence they share, the threshold of the
    score, and each modality's calibration with its origin. A version is never changed; a new one is a new row, and
    each combined test records the version it used."""

    __tablename__ = "fusion_policy"
    __table_args__ = (
        CheckConstraint("weight_fingerprint BETWEEN 0 AND 100 AND weight_face BETWEEN 0 AND 100"
                        " AND weight_voice BETWEEN 0 AND 100 AND weight_fingerprint + weight_face + weight_voice = 100",
                        name="fusion_policy_weights"),
        CheckConstraint("budget > 0 AND threshold > 0 AND threshold < 100", name="fusion_policy_values"),
    )

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    weight_fingerprint: Mapped[int] = mapped_column(SmallInteger)
    weight_face: Mapped[int] = mapped_column(SmallInteger)
    weight_voice: Mapped[int] = mapped_column(SmallInteger)
    budget: Mapped[float] = mapped_column(Double)
    threshold: Mapped[float] = mapped_column(Double)
    calibration: Mapped[dict] = mapped_column(JSONB)
    origin: Mapped[str] = mapped_column(String(200))


class FusedAttempt(BiometricBase):
    """H60: a combined test, 1:1 or 1:N, whose comparisons are attempts of their own that point to it. A 1:1 test names
    the enrolments it compared, and deleting any of them erases the test with its comparisons, as H35 does for an
    attempt; a 1:N test names none, so it stays (H41)."""

    __tablename__ = "fused_attempt"
    __table_args__ = (
        CheckConstraint("mode IN ('verify', 'identify')", name="fused_attempt_mode"),
        CheckConstraint("(mode = 'verify' AND fingerprint_enrolment_id IS NOT NULL AND gallery_size IS NULL)"
                        " OR (mode = 'identify' AND num_nonnulls(fingerprint_enrolment_id, face_enrolment_id,"
                        " voice_enrolment_id) = 0 AND gallery_size >= 1)", name="fused_attempt_target"),
        CheckConstraint("accepted = (score > threshold)", name="fused_attempt_decision"),
        CheckConstraint("duration_ms >= 0", name="fused_attempt_duration"),
        Index("ix_fused_attempt_subject_at", "subject_id", "at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    subject_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("subject.id"))
    mode: Mapped[str] = mapped_column(String(8))
    policy_id: Mapped[int] = mapped_column(ForeignKey("fusion_policy.id"))
    fingerprint_enrolment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("enrolment.id", ondelete="CASCADE"), index=True)
    face_enrolment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("enrolment.id", ondelete="CASCADE"), index=True)
    voice_enrolment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("enrolment.id", ondelete="CASCADE"), index=True)
    gallery_size: Mapped[int | None] = mapped_column(Integer)  # 1:N: the people compared
    score: Mapped[float] = mapped_column(Double)  # the points out of 100
    threshold: Mapped[float] = mapped_column(Double)
    accepted: Mapped[bool] = mapped_column(Boolean)
    evidence: Mapped[float] = mapped_column(Double)  # log10 of the combined likelihood ratio
    duration_ms: Mapped[int] = mapped_column(Integer)

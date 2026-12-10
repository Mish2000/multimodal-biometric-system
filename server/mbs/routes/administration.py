"""The administration's routes (H12): the accounts, a new administrator, disabling and enabling an account, deleting a
user account (H66), the audit log, the attempt history (H61) and deleting attempts from it (H65), the reports (H62), the
methods' thresholds (H63) and the combined test's policy versions (H64). A change asks for the acting administrator's
password again and is written to the audit log; reading, and a preview, is not a change."""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import AwareDatetime, BaseModel, Field

from .. import accounts, deletion, history, policies, reports, thresholds
from ..models import ADMIN
from .account import account_json
from .common import DatabasesDep, KeysDep
from .policy import SignedInDep, allow

router = APIRouter()


class NewAdministrator(BaseModel):
    password: str = Field(max_length=1024)  # the acting administrator's, asked again (H12)
    username: str = Field(max_length=64)
    email: str = Field(max_length=320)


class StatusChange(BaseModel):
    password: str = Field(max_length=1024)
    status: str = Field(max_length=16)


class AccountRemoval(BaseModel):
    password: str = Field(max_length=1024)  # the acting administrator's, asked again (H12, H66)


class HistoryRow(BaseModel):
    """The last row of a page, to read the next one after it."""
    at: AwareDatetime
    id: uuid.UUID


class HistoryFilters(BaseModel):
    """The history's filters (H61), each optional."""
    since: AwareDatetime | None = None
    until: AwareDatetime | None = None
    user: str | None = Field(default=None, max_length=32)
    type: Literal["fingerprint", "face", "voice", "combined"] | None = None
    mode: Literal["verify", "identify"] | None = None
    method: Literal["opencv-sift", "sift-geometry", "pore-sift", "learned-pore", "dense-cnn", "sface",
                    "ecapa-voxceleb"] | None = None  # H71: SIFT + geometry; H74: Dense CNN
    result: Literal["accepted", "rejected"] | None = None
    source: Literal["device", "file"] | None = None

    def filters(self) -> history.Filters:
        return history.Filters(since=self.since, until=self.until, user=self.user, type=self.type, mode=self.mode,
                               method=self.method, result=self.result, source=self.source)


class AttemptSearch(HistoryFilters):
    """The history's filters, each optional, in the body: the client's routes carry no query string, and a username
    in an address would be written to the server's access log (H61)."""
    after: HistoryRow | None = None
    limit: int = Field(default=history.PAGE, ge=1, le=history.PAGE)


class AttemptDeletion(BaseModel):
    """H65: one row of the history, an attempt of its own or a combined test with its comparisons."""
    password: str = Field(max_length=1024)  # the acting administrator's, asked again (H12)
    kind: Literal["attempt", "combined"]
    id: uuid.UUID


class MatchingDeletion(HistoryFilters):
    """H65: every row the filters match, as many as the administrator saw."""
    password: str = Field(max_length=1024)  # the acting administrator's, asked again (H12)
    expected: int = Field(ge=1)


class ReportFilters(BaseModel):
    """The reports' filters, as the history's (H62): the dates, 1:1 or 1:N, and the source; with the PC's time zone,
    whose midnight starts each day, checked against PostgreSQL's own list of zones."""
    dates: Literal["today", "week", "month"] | None = None
    mode: Literal["verify", "identify"] | None = None
    source: Literal["device", "file"] | None = None
    zone: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_+\-/]+$")


class ThresholdPreview(BaseModel):
    threshold: float = Field(allow_inf_nan=False)  # checked on the method's scale (H63)


class ThresholdChange(BaseModel):
    password: str = Field(max_length=1024)  # the acting administrator's, asked again (H12)
    expected: float = Field(allow_inf_nan=False)  # the threshold the administrator saw: another one changed it if not
    threshold: float = Field(allow_inf_nan=False)
    origin: str = Field(max_length=480)  # 1 to 120 characters without the spaces around them
    provisional: bool


class PolicyWeights(BaseModel):
    fingerprint: float = Field(allow_inf_nan=False)  # whole numbers from 5 to 90 that sum to 100 (H64)
    face: float = Field(allow_inf_nan=False)
    voice: float = Field(allow_inf_nan=False)


class PolicyPreview(BaseModel):
    weights: PolicyWeights
    threshold: float = Field(allow_inf_nan=False)  # whole points from 55 to 95


class PolicyChange(BaseModel):
    password: str = Field(max_length=1024)  # the acting administrator's, asked again (H12)
    expected: int  # the version the administrator saw: another one saved a version if it is no longer the last
    weights: PolicyWeights
    threshold: float = Field(allow_inf_nan=False)
    origin: str = Field(max_length=480)  # 1 to 120 characters without the spaces around them


@router.get("/api/admin/accounts")
@allow(ADMIN)
def admin_accounts(databases: DatabasesDep) -> dict:
    return {"accounts": accounts.list_accounts(databases)}


@router.post("/api/admin/administrators", status_code=201)
@allow(ADMIN)
def admin_new_administrator(body: NewAdministrator, databases: DatabasesDep,
                            account: SignedInDep) -> dict:
    created, one_time = accounts.create_administrator(databases, account.id, body.password, body.username, body.email)
    return {"account": account_json(created), "one_time_password": one_time}


@router.post("/api/admin/accounts/{account_id}/status", status_code=204)
@allow(ADMIN)
def admin_status(account_id: uuid.UUID, body: StatusChange, databases: DatabasesDep,
                 account: SignedInDep) -> None:
    accounts.set_status(databases, account.id, body.password, account_id, body.status)


@router.post("/api/admin/accounts/{account_id}/delete", status_code=204)
@allow(ADMIN)
def admin_delete_account(account_id: uuid.UUID, body: AccountRemoval, databases: DatabasesDep, keys: KeysDep,
                         account: SignedInDep) -> None:
    """H66: a user account deleted with its biometric data; an administrator account is only disabled."""
    deletion.delete_account(databases, keys, account.id, body.password, account_id)


@router.get("/api/admin/audit")
@allow(ADMIN)
def admin_audit(databases: DatabasesDep) -> dict:
    return {"entries": accounts.audit_log(databases)}


@router.post("/api/admin/attempts/search")
@allow(ADMIN)
def admin_attempts(body: AttemptSearch, databases: DatabasesDep, keys: KeysDep) -> dict:
    after = (body.after.at, body.after.id) if body.after is not None else None
    return history.search(databases, keys, body.filters(), after, body.limit)


@router.post("/api/admin/attempts/delete")
@allow(ADMIN)
def admin_delete_attempt(body: AttemptDeletion, databases: DatabasesDep, keys: KeysDep, account: SignedInDep) -> dict:
    return {"deleted": deletion.delete_attempt(databases, keys, account.id, body.password, body.kind, body.id)}


@router.post("/api/admin/attempts/delete-matching")
@allow(ADMIN)
def admin_delete_matching(body: MatchingDeletion, databases: DatabasesDep, keys: KeysDep,
                          account: SignedInDep) -> dict:
    return {"deleted": deletion.delete_matching(databases, keys, account.id, body.password, body.filters(),
                                                body.expected)}


@router.post("/api/admin/reports")
@allow(ADMIN)
def admin_reports(body: ReportFilters, databases: DatabasesDep) -> dict:
    filters = reports.Filters(dates=body.dates, mode=body.mode, source=body.source)
    return reports.reports(databases, filters, body.zone)


@router.post("/api/admin/thresholds/{code}/preview")
@allow(ADMIN)
def admin_threshold_preview(code: str, body: ThresholdPreview, databases: DatabasesDep) -> dict:
    return thresholds.preview(databases, code, body.threshold)


@router.post("/api/admin/thresholds/{code}")
@allow(ADMIN)
def admin_threshold(code: str, body: ThresholdChange, databases: DatabasesDep, account: SignedInDep) -> dict:
    return {"method": thresholds.change(databases, account.id, body.password, code, body.expected, body.threshold,
                                        body.origin, body.provisional)}


@router.post("/api/admin/fusion/preview")
@allow(ADMIN)
def admin_policy_preview(body: PolicyPreview, databases: DatabasesDep) -> dict:
    return policies.preview(databases, body.weights.model_dump(), body.threshold)


@router.post("/api/admin/fusion/policy")
@allow(ADMIN)
def admin_policy(body: PolicyChange, databases: DatabasesDep, account: SignedInDep) -> dict:
    return {"policy": policies.change(databases, account.id, body.password, body.expected, body.weights.model_dump(),
                                      body.threshold, body.origin)}

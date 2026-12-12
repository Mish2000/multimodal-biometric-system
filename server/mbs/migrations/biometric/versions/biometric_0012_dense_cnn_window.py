"""H77: Dense CNN with the research's window of 128 (its decision F8), and the pinned research version moved from
7071229 to 0e6a1d5. Between the two commits the research changed no file of OpenCV SIFT, Pore SIFT or Pore CNN (only
src/fpl3/dense and its tests), so their algorithm rows and templates move to the new version as they are. Dense CNN's
templates came from the 64 window's network and cannot serve the new one: they are deleted, and made again from their
samples on first use (H38, H42); the attempts it decided keep their scores and thresholds. Its threshold moves to the
new scale, provisional: 27, the highest score of the 308 strangers' searches of H75's benchmark run again with the
128 window over 2,142 templates (the highest of H70's 2,997 different-finger pairs is 13), so that one threshold
serves 1:1 and 1:N. An administrator's earlier change (H63, in the audit log) belonged to the old scale."""

import sqlalchemy as sa
from alembic import op

revision = "biometric_0012"
down_revision = "biometric_0011"
branch_labels = None
depends_on = None

EARLIER = "7071229885115bb5f4976b714ce10fa7f9520828"
RESEARCH_COMMIT = "0e6a1d505cf842146e37d7d37eb3fdde06a72633"  # methods/research-pin.toml (H10, H77)
THRESHOLD = 27
ORIGIN = "the highest stranger score of SD302's 1:N test, 2,142 templates (H77); H70's highest different finger 13"
EARLIER_THRESHOLD = 5
EARLIER_ORIGIN = "the highest H70 different-finger score, one person on the HiScan PRO"  # biometric_0011 (H74)


def _dense_threshold(value: float, origin: str) -> None:
    op.execute(sa.text("UPDATE algorithm SET threshold = :value, threshold_provisional = true, threshold_origin = :origin,"
                       " threshold_changed_at = NULL WHERE code = 'dense-cnn'").bindparams(value=value, origin=origin))


def upgrade() -> None:
    op.execute("DELETE FROM template WHERE algorithm = 'dense-cnn'")
    op.execute(sa.text("UPDATE algorithm SET version = :new WHERE version = :old AND modality = 'fingerprint'")
               .bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    op.execute(sa.text("UPDATE template SET version = :new WHERE version = :old").bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    _dense_threshold(THRESHOLD, ORIGIN)


def downgrade() -> None:
    # The 128 window's templates cannot serve the 64 window's network either.
    op.execute("DELETE FROM template WHERE algorithm = 'dense-cnn'")
    op.execute(sa.text("UPDATE template SET version = :old WHERE version = :new").bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    op.execute(sa.text("UPDATE algorithm SET version = :old WHERE version = :new AND modality = 'fingerprint'")
               .bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    _dense_threshold(EARLIER_THRESHOLD, EARLIER_ORIGIN)

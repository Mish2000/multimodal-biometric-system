"""H74: Dense CNN, the research's learned dense descriptor (its decision F7), as a fifth fingerprint method, and the
pinned research version moved from 606c8d3 to 7071229. Between the two commits the research changed no file of OpenCV
SIFT, Pore SIFT or Pore CNN (it added src/fpl3/dense and its tests), so their algorithm rows and every template they
stored move to the new version as they are. Dense CNN's threshold, 5 matched points that agree with one similarity
transform, is the highest score of 4,347 different-finger pairs of H70's captures on the HiScan PRO (one person), and
the highest of SD302's plain vs plain operational thresholds of the research (RxJ 5, QxJ 4): provisional.
Its templates are made at enrolment and, for earlier enrolments, on first use (H38, H42)."""

import sqlalchemy as sa
from alembic import op

revision = "biometric_0011"
down_revision = "biometric_0010"
branch_labels = None
depends_on = None

EARLIER = "606c8d33a7a27570b5bb55cca8248259b9b6ba8a"
RESEARCH_COMMIT = "7071229885115bb5f4976b714ce10fa7f9520828"  # methods/research-pin.toml (H10, H74)
ORIGIN = "the highest H70 different-finger score, one person on the HiScan PRO"


def upgrade() -> None:
    op.execute(sa.text("UPDATE algorithm SET version = :new WHERE version = :old AND modality = 'fingerprint'")
               .bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    op.execute(sa.text("UPDATE template SET version = :new WHERE version = :old").bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    algorithm = sa.table("algorithm", sa.column("code", sa.String), sa.column("modality", sa.String),
                         sa.column("version", sa.String), sa.column("threshold", sa.Double),
                         sa.column("threshold_provisional", sa.Boolean), sa.column("threshold_origin", sa.String))
    op.bulk_insert(algorithm, [
        {"code": "dense-cnn", "modality": "fingerprint", "version": RESEARCH_COMMIT, "threshold": 5,
         "threshold_provisional": True, "threshold_origin": ORIGIN},
    ])


def downgrade() -> None:
    # Without the method, its templates and the attempts it decided cannot stay.
    op.execute("DELETE FROM template WHERE algorithm = 'dense-cnn'")
    op.execute("DELETE FROM attempt WHERE algorithm = 'dense-cnn'")
    op.execute("DELETE FROM algorithm WHERE code = 'dense-cnn'")
    op.execute(sa.text("UPDATE template SET version = :old WHERE version = :new").bindparams(new=RESEARCH_COMMIT, old=EARLIER))
    op.execute(sa.text("UPDATE algorithm SET version = :old WHERE version = :new AND modality = 'fingerprint'")
               .bindparams(new=RESEARCH_COMMIT, old=EARLIER))

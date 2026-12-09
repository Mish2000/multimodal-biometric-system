"""H71: SIFT + geometry, the system's own comparison of OpenCV SIFT's stored templates, as a fourth fingerprint
method. It has no template of its own; its version is that of the templates it reads. Its threshold, 10 matched
points that agree with one similarity transform, is the highest of 2,997 different-finger pairs on the HiScan PRO (H70);
on SD302's plain vs plain development pairs it lets 0 % (RxJ) and 0.015 % (QxJ) of the different fingers through, below
H6's 0.1 %, since a 1:N search compares a capture with the whole gallery."""

import sqlalchemy as sa
from alembic import op

revision = "biometric_0009"
down_revision = "biometric_0008"
branch_labels = None
depends_on = None

RESEARCH_COMMIT = "606c8d33a7a27570b5bb55cca8248259b9b6ba8a"  # the pinned OpenCV SIFT templates (H10)
ORIGIN = "the highest H70 different-finger score; SD302 development FAR 0 % (RxJ), 0.015 % (QxJ)"


def upgrade() -> None:
    algorithm = sa.table("algorithm", sa.column("code", sa.String), sa.column("modality", sa.String),
                         sa.column("version", sa.String), sa.column("threshold", sa.Double),
                         sa.column("threshold_provisional", sa.Boolean), sa.column("threshold_origin", sa.String))
    op.bulk_insert(algorithm, [
        {"code": "sift-geometry", "modality": "fingerprint", "version": RESEARCH_COMMIT, "threshold": 10,
         "threshold_provisional": False, "threshold_origin": ORIGIN},
    ])


def downgrade() -> None:
    op.execute("DELETE FROM algorithm WHERE code = 'sift-geometry'")

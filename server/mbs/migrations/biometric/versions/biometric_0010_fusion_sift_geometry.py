"""H72: the combined test compares the fingerprint by SIFT + geometry (H71) instead of OpenCV SIFT, in a new version of
its policy. The version keeps the weights, the shared evidence and the threshold of the version before it; only the
fingerprint's calibration changes, and it now names its method. The curve is fitted as H60 fitted OpenCV SIFT's, by
prior-weighted logistic regression on SD302's plain vs plain development pairs (626 same finger, 61,974 different
people), here linear in the number of pairs, as the face's and the voice's curves are: ln LR = 0.3308 (pairs - 9.155),
neutral at about 9 pairs. On the test pairs it is better calibrated than a curve in ln(1 + pairs) (Cllr 0.140 against
0.172), and none of their 64,251 different-person pairs reaches a ratio of 1,000. Every stored test keeps its own
version and decision."""

from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "biometric_0010"
down_revision = "biometric_0009"
branch_labels = None
depends_on = None

FINGERPRINT = {
    "form": "linear", "k": 0.3308, "t": 9.155, "algorithm": "sift-geometry", "provisional": False,
    "origin": "SIFT + geometry on SD302 plain vs plain development pairs (626 same finger, 61,974 different people)",
}

POLICY = sa.table(
    "fusion_policy", sa.column("id", sa.SmallInteger), sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("weight_fingerprint", sa.SmallInteger), sa.column("weight_face", sa.SmallInteger),
    sa.column("weight_voice", sa.SmallInteger), sa.column("budget", sa.Double), sa.column("threshold", sa.Double),
    sa.column("calibration", JSONB), sa.column("origin", sa.String))


def upgrade() -> None:
    latest = op.get_bind().execute(sa.select(POLICY).order_by(POLICY.c.id.desc()).limit(1)).mappings().one()
    op.bulk_insert(POLICY, [{
        "id": latest["id"] + 1, "created_at": datetime.now(UTC), "weight_fingerprint": latest["weight_fingerprint"],
        "weight_face": latest["weight_face"], "weight_voice": latest["weight_voice"], "budget": latest["budget"],
        "threshold": latest["threshold"], "calibration": {**latest["calibration"], "fingerprint": FINGERPRINT},
        "origin": f"H72: the fingerprint by SIFT + geometry, its curve fitted on SD302 as H60's; the weights and the"
                  f" threshold of version {latest['id']}",
    }])


def downgrade() -> None:
    # The versions that compare the fingerprint by SIFT + geometry go, with the combined tests they decided (their
    # comparisons go with them): before H72 every version's fingerprint is OpenCV SIFT's.
    named = "(calibration -> 'fingerprint') ? 'algorithm'"
    op.execute(f"DELETE FROM fused_attempt WHERE policy_id IN (SELECT id FROM fusion_policy WHERE {named})")
    op.execute(f"DELETE FROM fusion_policy WHERE {named}")

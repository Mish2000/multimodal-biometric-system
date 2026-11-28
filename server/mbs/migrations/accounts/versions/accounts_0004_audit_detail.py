"""H63: an audit entry can carry the details of its change, such as a threshold's earlier and new values, whether it is
provisional, and where it comes from. Earlier entries keep none."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "accounts_0004"
down_revision = "accounts_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("audit_log", sa.Column("detail", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("audit_log", "detail")

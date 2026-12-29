"""Record when an analysis started, to tell a cut-off one from a running one.

Revision ID: 0006_analysis_started_at
Revises: 0005_estimates
Create Date: 2026-12-29

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006_analysis_started_at"
down_revision: Union[str, Sequence[str], None] = "0005_estimates"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("images", sa.Column("analysis_started_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("images", "analysis_started_at")

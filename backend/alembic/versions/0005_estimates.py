"""Add facade measurements to photos and custom rates to projects.

Revision ID: 0005_estimates
Revises: 0004_designs
Create Date: 2026-12-29

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_estimates"
down_revision: Union[str, Sequence[str], None] = "0004_designs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("images", sa.Column("measurement", postgresql.JSONB(), nullable=True))
    op.add_column("projects", sa.Column("rates", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "rates")
    op.drop_column("images", "measurement")

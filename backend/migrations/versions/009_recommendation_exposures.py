"""Sparse client-observed recommendation impressions; disabled until UTC policy accepted.

Revision ID: 009_recommendation_exposures
Revises: 008_recommendation_feedback
"""

from alembic import op

revision = "009_recommendation_exposures"
down_revision = "008_recommendation_feedback"
branch_labels = None
depends_on = None


def upgrade():
    for statement in [
        """CREATE TABLE personal.recommendation_exposures (
          user_id uuid NOT NULL, event_id uuid NOT NULL,
          namespace text NOT NULL CHECK(namespace='anilist'),
          media_type text NOT NULL CHECK(media_type IN ('anime','manga')),
          external_id text NOT NULL CHECK(external_id ~ '^[1-9][0-9]{0,9}$'
            AND length(external_id)<=10 AND external_id::bigint<=2147483647),
          kind text NOT NULL CHECK(kind IN ('favorites','taste','similar')),
          context_hash text NOT NULL CHECK(context_hash ~ '^[0-9a-f]{64}$'),
          first_seen_at timestamptz NOT NULL, event_day date NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY(user_id,event_id),
          UNIQUE(user_id,namespace,media_type,external_id,kind,context_hash,event_day),
          CHECK(event_day=(first_seen_at AT TIME ZONE 'UTC')::date))""",
        # Owner cleanup and globally bounded maintenance are distinct access paths.
        "CREATE INDEX recommendation_exposures_owner_time ON personal.recommendation_exposures(user_id,first_seen_at,event_id)",
        "CREATE INDEX recommendation_exposures_retention ON personal.recommendation_exposures(first_seen_at,event_id)",
        "ALTER TABLE personal.recommendation_exposures ENABLE ROW LEVEL SECURITY",
        "ALTER TABLE personal.recommendation_exposures FORCE ROW LEVEL SECURITY",
        """CREATE POLICY owner_only ON personal.recommendation_exposures TO alcor_runtime
           USING(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)
           WITH CHECK(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)""",
        "GRANT SELECT,INSERT,DELETE ON personal.recommendation_exposures TO alcor_runtime",
    ]:
        op.execute(statement)


def downgrade():
    raise RuntimeError("Use a reviewed forward migration or restore")

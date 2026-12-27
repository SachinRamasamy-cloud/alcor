"""Private resume positions, independent of tracking sessions."""

from alembic import op

revision = "012_playback"
down_revision = "011_adaptive_learning"
branch_labels = None
depends_on = None


def upgrade():
    for sql in [
        """CREATE TABLE personal.playback_progress (
          user_id uuid NOT NULL, media_id uuid NOT NULL REFERENCES catalogue.media(id),
          reference text NOT NULL, episode_key text NOT NULL CHECK(length(episode_key) BETWEEN 1 AND 128),
          position_seconds double precision NOT NULL CHECK(position_seconds>=0 AND position_seconds<=duration_seconds),
          duration_seconds double precision NOT NULL CHECK(duration_seconds>0 AND duration_seconds<'Infinity'::float8),
          audio_language text NOT NULL, subtitle_language text,
          version bigint NOT NULL DEFAULT 1 CHECK(version>0),
          updated_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY(user_id, media_id, episode_key))""",
        "CREATE INDEX playback_recent ON personal.playback_progress(user_id,updated_at DESC)",
        "ALTER TABLE personal.playback_progress ENABLE ROW LEVEL SECURITY",
        "ALTER TABLE personal.playback_progress FORCE ROW LEVEL SECURITY",
        """CREATE POLICY owner_only ON personal.playback_progress TO alcor_runtime
          USING(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)
          WITH CHECK(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)""",
        "GRANT SELECT,INSERT,UPDATE,DELETE ON personal.playback_progress TO alcor_runtime",
    ]:
        op.execute(sql)


def downgrade():
    raise RuntimeError("Use reviewed recovery to preserve private positions")

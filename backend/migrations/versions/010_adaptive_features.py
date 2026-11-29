"""Permission-gated, reviewed shared feature revisions; no metadata scraping.

Revision ID: 010_adaptive_features
Revises: 009_recommendation_exposures
"""
from alembic import op

revision = "010_adaptive_features"
down_revision = "009_recommendation_exposures"
branch_labels = None
depends_on = None


def upgrade():
    for statement in [
        """CREATE TABLE catalogue.adaptive_feature_epoch (
          singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
          epoch bigint NOT NULL DEFAULT 1 CHECK(epoch>0))""",
        "INSERT INTO catalogue.adaptive_feature_epoch(singleton) VALUES(true)",
        """CREATE TABLE catalogue.adaptive_permissions (
          id text PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 128),
          description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
          enabled boolean NOT NULL DEFAULT false,
          source_kind text NOT NULL CHECK(source_kind IN ('original_editorial','licensed')),
          approved_at timestamptz NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())""",
        """CREATE TABLE catalogue.media_feature_revisions (
          media_id uuid NOT NULL REFERENCES catalogue.media(id),
          schema_id text NOT NULL CHECK(schema_id='narrative-v1'),
          revision bigint NOT NULL CHECK(revision>0),
          values_json jsonb NOT NULL CHECK(jsonb_typeof(values_json)='array' AND jsonb_array_length(values_json)=32),
          permission_id text NOT NULL REFERENCES catalogue.adaptive_permissions(id),
          provenance jsonb NOT NULL CHECK(jsonb_typeof(provenance)='object'),
          observed_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY(media_id,schema_id,revision))""",
        """CREATE TABLE catalogue.media_feature_heads (
          media_id uuid NOT NULL REFERENCES catalogue.media(id),
          schema_id text NOT NULL CHECK(schema_id='narrative-v1'), revision bigint NOT NULL,
          PRIMARY KEY(media_id,schema_id),
          FOREIGN KEY(media_id,schema_id,revision)
            REFERENCES catalogue.media_feature_revisions(media_id,schema_id,revision))""",
        "CREATE INDEX media_feature_heads_schema ON catalogue.media_feature_heads(schema_id,media_id)",
        "CREATE INDEX media_feature_permissions ON catalogue.media_feature_revisions(permission_id,media_id)",
        """CREATE FUNCTION catalogue.bump_adaptive_epoch() RETURNS trigger
          LANGUAGE plpgsql SET search_path=pg_catalog AS $$
          BEGIN
            UPDATE catalogue.adaptive_feature_epoch SET epoch=epoch+1 WHERE singleton;
            RETURN NULL;
          END $$""",
        """CREATE TRIGGER adaptive_heads_changed AFTER INSERT OR UPDATE OR DELETE
          ON catalogue.media_feature_heads FOR EACH STATEMENT EXECUTE FUNCTION catalogue.bump_adaptive_epoch()""",
        """CREATE TRIGGER adaptive_permission_changed AFTER UPDATE OR DELETE
          ON catalogue.adaptive_permissions FOR EACH STATEMENT EXECUTE FUNCTION catalogue.bump_adaptive_epoch()""",
        """CREATE FUNCTION catalogue.immutable_adaptive_revision() RETURNS trigger
          LANGUAGE plpgsql SET search_path=pg_catalog AS $$
          BEGIN RAISE EXCEPTION 'Feature revisions are immutable; publish a new revision'; END $$""",
        """CREATE TRIGGER adaptive_revision_immutable BEFORE UPDATE
          ON catalogue.media_feature_revisions FOR EACH ROW EXECUTE FUNCTION catalogue.immutable_adaptive_revision()""",
        "GRANT SELECT ON catalogue.adaptive_feature_epoch,catalogue.adaptive_permissions,catalogue.media_feature_revisions,catalogue.media_feature_heads TO alcor_runtime",
        "REVOKE ALL ON FUNCTION catalogue.bump_adaptive_epoch(),catalogue.immutable_adaptive_revision() FROM PUBLIC",
    ]:
        op.execute(statement)


def downgrade():
    raise RuntimeError("Disable adaptive flags, then use a reviewed forward migration or restore")

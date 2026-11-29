"""Sparse opt-in online learning state, transactional outbox and scoped queue claim.

Revision ID: 011_adaptive_learning
Revises: 010_adaptive_features
"""
from alembic import op

revision = "011_adaptive_learning"
down_revision = "010_adaptive_features"
branch_labels = None
depends_on = None


def upgrade():
    for statement in [
        "DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='alcor_adaptive_dispatch') THEN CREATE ROLE alcor_adaptive_dispatch NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='alcor_adaptive_worker') THEN CREATE ROLE alcor_adaptive_worker NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF; END $$",
        """CREATE TABLE personal.taste_controls (
          user_id uuid NOT NULL, media_type text NOT NULL CHECK(media_type IN ('anime','manga')),
          enabled boolean NOT NULL DEFAULT false, version bigint NOT NULL DEFAULT 1 CHECK(version>0),
          generation uuid NOT NULL DEFAULT gen_random_uuid(), desired_revision bigint NOT NULL DEFAULT 1 CHECK(desired_revision>0),
          updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,media_type))""",
        """CREATE TABLE personal.taste_models (
          user_id uuid NOT NULL, media_type text NOT NULL,
          schema_id text NOT NULL DEFAULT 'narrative-v1' CHECK(schema_id='narrative-v1'),
          generation uuid NOT NULL, epoch bigint NOT NULL CHECK(epoch>0),
          revision bigint NOT NULL CHECK(revision>0), applied_revision bigint NOT NULL CHECK(applied_revision>0),
          state text NOT NULL CHECK(state IN ('building','ready','insufficient')),
          observations integer NOT NULL CHECK(observations>=0), waiting integer NOT NULL DEFAULT 0 CHECK(waiting>=0),
          statistics bytea NOT NULL CHECK(octet_length(statistics)=17740),
          updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,media_type),
          FOREIGN KEY(user_id,media_type) REFERENCES personal.taste_controls(user_id,media_type) ON DELETE CASCADE)""",
        """CREATE TABLE personal.taste_applied_evidence (
          user_id uuid NOT NULL, media_id uuid NOT NULL REFERENCES catalogue.media(id), media_type text NOT NULL,
          library_version integer NOT NULL CHECK(library_version>0),
          rating smallint CHECK(rating BETWEEN 1 AND 10),
          feature_revision bigint, values_json jsonb, used boolean NOT NULL DEFAULT false,
          PRIMARY KEY(user_id,media_id),
          CHECK(NOT used OR (rating IS NOT NULL AND feature_revision IS NOT NULL AND values_json IS NOT NULL)),
          CHECK((feature_revision IS NULL AND values_json IS NULL) OR (feature_revision>0 AND jsonb_typeof(values_json)='array' AND jsonb_array_length(values_json)=32)),
          FOREIGN KEY(user_id,media_type) REFERENCES personal.taste_controls(user_id,media_type) ON DELETE CASCADE)""",
        "CREATE INDEX taste_evidence_owner_type ON personal.taste_applied_evidence(user_id,media_type,media_id)",
        """CREATE TABLE personal.taste_pending_changes (
          user_id uuid NOT NULL, media_id uuid NOT NULL REFERENCES catalogue.media(id), media_type text NOT NULL,
          desired_revision bigint NOT NULL CHECK(desired_revision>0),
          PRIMARY KEY(user_id,media_id),
          FOREIGN KEY(user_id,media_type) REFERENCES personal.taste_controls(user_id,media_type) ON DELETE CASCADE)""",
        "CREATE INDEX taste_pending_owner ON personal.taste_pending_changes(user_id,media_type,desired_revision,media_id)",
        """CREATE TABLE personal.taste_learning_jobs (
          user_id uuid NOT NULL, media_type text NOT NULL,
          state text NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','running','failed')),
          available_at timestamptz NOT NULL DEFAULT now(),
          lease_token uuid, lease_until timestamptz,
          attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
          rebuilding boolean NOT NULL DEFAULT true, rebuild_after uuid,
          last_error text CHECK(last_error IS NULL OR last_error IN ('NUMERICAL_FAILURE','WORKER_FAILURE')),
          PRIMARY KEY(user_id,media_type),
          FOREIGN KEY(user_id,media_type) REFERENCES personal.taste_controls(user_id,media_type) ON DELETE CASCADE)""",
        "CREATE INDEX taste_jobs_ready ON personal.taste_learning_jobs(available_at,user_id,media_type) WHERE state='ready'",
        "CREATE INDEX taste_jobs_expired ON personal.taste_learning_jobs(lease_until) WHERE state='running'",
        """CREATE FUNCTION personal.enqueue_rating_change() RETURNS trigger
          LANGUAGE plpgsql SET search_path=pg_catalog AS $$
          DECLARE owner_id uuid; title_id uuid; kind text; target bigint;
          BEGIN
            -- Keep opted-in evidence dirty even when serving/worker flags are paused.
            -- Otherwise reenabling could serve a model with missed rating edits.
            IF TG_OP='UPDATE' AND NEW.rating IS NOT DISTINCT FROM OLD.rating
               AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN RETURN NULL; END IF;
            IF TG_OP='INSERT' AND NEW.rating IS NULL THEN RETURN NULL; END IF;
            IF TG_OP='DELETE' THEN owner_id:=OLD.user_id; title_id:=OLD.media_id;
            ELSE owner_id:=NEW.user_id; title_id:=NEW.media_id; END IF;
            SELECT media_type INTO kind FROM catalogue.media WHERE id=title_id;
            UPDATE personal.taste_controls SET desired_revision=desired_revision+1,updated_at=now()
              WHERE user_id=owner_id AND media_type=kind AND enabled
              RETURNING desired_revision INTO target;
            IF target IS NULL THEN RETURN NULL; END IF;
            INSERT INTO personal.taste_pending_changes(user_id,media_id,media_type,desired_revision)
              VALUES(owner_id,title_id,kind,target)
              ON CONFLICT(user_id,media_id) DO UPDATE SET desired_revision=excluded.desired_revision;
            INSERT INTO personal.taste_learning_jobs(user_id,media_type,rebuilding)
              VALUES(owner_id,kind,false)
              ON CONFLICT(user_id,media_type) DO UPDATE SET available_at=now(),
                state=CASE WHEN personal.taste_learning_jobs.state='running' THEN 'running' ELSE 'ready' END,
                attempts=CASE WHEN personal.taste_learning_jobs.state='running' THEN personal.taste_learning_jobs.attempts ELSE 0 END,
                last_error=NULL;
            RETURN NULL;
          END $$""",
        """CREATE TRIGGER adaptive_rating_change AFTER INSERT OR UPDATE OR DELETE
          ON personal.library_entries FOR EACH ROW EXECUTE FUNCTION personal.enqueue_rating_change()""",
        "REVOKE ALL ON FUNCTION personal.enqueue_rating_change() FROM PUBLIC",
    ]:
        op.execute(statement)
    for table in ('taste_controls','taste_models','taste_applied_evidence','taste_pending_changes','taste_learning_jobs'):
        for statement in [
            f"ALTER TABLE personal.{table} ENABLE ROW LEVEL SECURITY",
            f"ALTER TABLE personal.{table} FORCE ROW LEVEL SECURITY",
            f"""CREATE POLICY owner_only ON personal.{table} TO alcor_runtime,alcor_adaptive_worker
              USING(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)
              WITH CHECK(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)""",
            f"GRANT SELECT,INSERT,UPDATE,DELETE ON personal.{table} TO alcor_runtime",
        ]:
            op.execute(statement)
    op.execute("GRANT USAGE ON SCHEMA catalogue,personal TO alcor_adaptive_worker")
    op.execute("GRANT SELECT(id,media_type) ON catalogue.media TO alcor_adaptive_worker")
    op.execute("GRANT SELECT ON catalogue.adaptive_feature_epoch,catalogue.adaptive_permissions,catalogue.media_feature_heads,catalogue.media_feature_revisions TO alcor_adaptive_worker")
    op.execute("GRANT SELECT(user_id,media_id,rating,version,deleted_at) ON personal.library_entries TO alcor_adaptive_worker")
    op.execute("CREATE POLICY adaptive_worker_library ON personal.library_entries FOR SELECT TO alcor_adaptive_worker USING(user_id=nullif(current_setting('alcor.user_id',true),'')::uuid)")
    op.execute("GRANT SELECT,UPDATE(desired_revision) ON personal.taste_controls TO alcor_adaptive_worker")
    for table in ('taste_models','taste_applied_evidence','taste_pending_changes','taste_learning_jobs'):
        op.execute(f"GRANT SELECT,INSERT,UPDATE,DELETE ON personal.{table} TO alcor_adaptive_worker")
    # These security-definer functions are owned by the migration/maintenance
    # role, NOT the runtime role. Only a dedicated dispatcher gets EXECUTE.
    # They take no account IDs or arbitrary SQL and return no ratings/model data.
    op.execute("""CREATE FUNCTION personal.adaptive_reconcile() RETURNS integer
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE row record; current_epoch bigint; count_jobs integer:=0;
      BEGIN
        SELECT epoch INTO current_epoch FROM catalogue.adaptive_feature_epoch WHERE singleton;
        FOR row IN SELECT c.user_id,c.media_type FROM personal.taste_controls c
          LEFT JOIN personal.taste_models m USING(user_id,media_type)
          LEFT JOIN personal.taste_learning_jobs j USING(user_id,media_type)
          WHERE c.enabled AND (m.user_id IS NULL OR m.epoch<>current_epoch
            OR m.generation<>c.generation OR m.applied_revision<>c.desired_revision
            OR m.state='building')
            AND j.user_id IS NULL
          ORDER BY c.user_id,c.media_type LIMIT 100 FOR UPDATE OF c SKIP LOCKED
        LOOP
          INSERT INTO personal.taste_learning_jobs(user_id,media_type,rebuilding)
            VALUES(row.user_id,row.media_type,true) ON CONFLICT DO NOTHING;
          count_jobs:=count_jobs+1;
        END LOOP;
        RETURN count_jobs;
      END $$""")
    op.execute("""CREATE FUNCTION personal.adaptive_claim() RETURNS TABLE(user_id uuid,media_type text,lease_token uuid)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN
        RETURN QUERY WITH selected AS (
          SELECT j.user_id,j.media_type FROM personal.taste_learning_jobs j
          WHERE (j.state='ready' AND j.available_at<=now())
             OR (j.state='running' AND j.lease_until<now())
          ORDER BY j.available_at,j.user_id,j.media_type LIMIT 1 FOR UPDATE SKIP LOCKED
        ) UPDATE personal.taste_learning_jobs j SET state='running',lease_token=gen_random_uuid(),
            lease_until=now()+interval '60 seconds',attempts=j.attempts+1
          FROM selected s WHERE j.user_id=s.user_id AND j.media_type=s.media_type
          RETURNING j.user_id,j.media_type,j.lease_token;
      END $$""")
    op.execute("GRANT USAGE ON SCHEMA personal TO alcor_adaptive_dispatch")
    for function in ('adaptive_reconcile','adaptive_claim'):
        op.execute(f"REVOKE ALL ON FUNCTION personal.{function}() FROM PUBLIC,alcor_runtime")
        op.execute(f"GRANT EXECUTE ON FUNCTION personal.{function}() TO alcor_adaptive_dispatch")


def downgrade():
    raise RuntimeError("Disable adaptive flags and workers; use a reviewed forward migration or restore")

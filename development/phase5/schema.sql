-- Candidate additive shadow schema. NEVER run against production until reviewed.
BEGIN;
CREATE SCHEMA IF NOT EXISTS lesson_shadow_v1;
CREATE TABLE IF NOT EXISTS lesson_shadow_v1.snapshot (
  id text PRIMARY KEY, source_revision bigint NOT NULL CHECK (source_revision >= 1),
  workspace jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS lesson_shadow_v1.project (
  snapshot_id text REFERENCES lesson_shadow_v1.snapshot(id), project_id text NOT NULL,
  position integer NOT NULL CHECK(position >= 0), metadata jsonb NOT NULL,
  PRIMARY KEY(snapshot_id, project_id), UNIQUE(snapshot_id, position)
);
CREATE TABLE IF NOT EXISTS lesson_shadow_v1.week (
  snapshot_id text NOT NULL, project_id text NOT NULL, week_id text NOT NULL,
  position integer NOT NULL CHECK(position >= 0), version bigint NOT NULL CHECK(version >= 0),
  metadata jsonb NOT NULL, has_history boolean NOT NULL, html_parts jsonb NOT NULL,
  PRIMARY KEY(snapshot_id, project_id, week_id), UNIQUE(snapshot_id, project_id, position),
  FOREIGN KEY(snapshot_id, project_id) REFERENCES lesson_shadow_v1.project(snapshot_id, project_id)
);
CREATE TABLE IF NOT EXISTS lesson_shadow_v1.revision (
  snapshot_id text NOT NULL, project_id text NOT NULL, week_id text NOT NULL,
  position integer NOT NULL CHECK(position >= 0), metadata jsonb NOT NULL, html_parts jsonb NOT NULL,
  PRIMARY KEY(snapshot_id, project_id, week_id, position),
  FOREIGN KEY(snapshot_id, project_id, week_id) REFERENCES lesson_shadow_v1.week(snapshot_id, project_id, week_id)
);
CREATE TABLE IF NOT EXISTS lesson_shadow_v1.media (
  snapshot_id text REFERENCES lesson_shadow_v1.snapshot(id), id text NOT NULL,
  uri text NOT NULL, byte_sha256 text NOT NULL, size bigint NOT NULL CHECK(size > 0),
  PRIMARY KEY(snapshot_id,id), CHECK(id ~ '^[0-9a-f]{64}$'), CHECK(byte_sha256 ~ '^[0-9a-f]{64}$')
);
COMMIT;

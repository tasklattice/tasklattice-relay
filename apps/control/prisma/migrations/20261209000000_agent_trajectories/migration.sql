-- Phase 1: Agent conversation feedback & ATIF v1.2 trajectory curation assets.
CREATE TABLE IF NOT EXISTS tasklattice.agent_trajectories (
  id                  TEXT PRIMARY KEY,
  project_id          TEXT NOT NULL REFERENCES tasklattice.projects(id) ON DELETE CASCADE,
  memory_id           TEXT,
  instance_id         TEXT NOT NULL,
  user_id             TEXT NOT NULL,
  session_id          TEXT NOT NULL,
  message_key         TEXT NOT NULL,
  model_routing_id    TEXT,
  model_alias         TEXT,
  user_prompt         TEXT NOT NULL,
  assistant_reply     TEXT NOT NULL,
  recalled_memories   JSONB NOT NULL DEFAULT '[]'::jsonb,
  steps               JSONB NOT NULL DEFAULT '[]'::jsonb,
  feedback_rating     TEXT,
  feedback_tags       JSONB NOT NULL DEFAULT '[]'::jsonb,
  feedback_note       TEXT,
  feedback_by_user_id TEXT,
  feedback_at         TIMESTAMPTZ(6),
  synced_to_memory    BOOLEAN NOT NULL DEFAULT FALSE,
  memory_document_id  TEXT,
  curation_status     TEXT NOT NULL DEFAULT 'pending',
  curated_by          TEXT,
  curated_at          TIMESTAMPTZ(6),
  curated_note        TEXT,
  redacted            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS agent_trajectories_project_session_msg_key
  ON tasklattice.agent_trajectories (project_id, session_id, message_key);

CREATE INDEX IF NOT EXISTS agent_trajectories_project_memory_created_idx
  ON tasklattice.agent_trajectories (project_id, memory_id, created_at DESC);

CREATE INDEX IF NOT EXISTS agent_trajectories_project_curation_rating_idx
  ON tasklattice.agent_trajectories (project_id, curation_status, feedback_rating);

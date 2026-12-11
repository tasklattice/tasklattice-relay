-- Phase 2: Developer-owned Harbor/ATIF Evaluation Datasets and Eval Runs.
CREATE TABLE IF NOT EXISTS tasklattice.eval_datasets (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES tasklattice.projects(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL,
  agent_id      TEXT,
  name          TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  source        TEXT NOT NULL DEFAULT 'manual',
  cases         JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS eval_datasets_project_updated_idx
  ON tasklattice.eval_datasets (project_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS eval_datasets_project_agent_idx
  ON tasklattice.eval_datasets (project_id, agent_id);

CREATE TABLE IF NOT EXISTS tasklattice.eval_runs (
  id                 TEXT PRIMARY KEY,
  project_id         TEXT NOT NULL REFERENCES tasklattice.projects(id) ON DELETE CASCADE,
  dataset_id         TEXT NOT NULL REFERENCES tasklattice.eval_datasets(id) ON DELETE CASCADE,
  dataset_name       TEXT NOT NULL,
  owner_user_id      TEXT NOT NULL,
  agent_id           TEXT,
  target_name        TEXT NOT NULL,
  system_prompt      TEXT NOT NULL DEFAULT '',
  model_routing_id   TEXT NOT NULL,
  model_routing_name TEXT NOT NULL,
  judge_routing_id   TEXT,
  status             TEXT NOT NULL DEFAULT 'running',
  total_cases        INTEGER NOT NULL DEFAULT 0,
  passed_cases       INTEGER NOT NULL DEFAULT 0,
  pass_rate          DOUBLE PRECISION NOT NULL DEFAULT 0,
  avg_score          DOUBLE PRECISION NOT NULL DEFAULT 0,
  policy_pass_rate   DOUBLE PRECISION NOT NULL DEFAULT 1,
  avg_latency_ms     INTEGER NOT NULL DEFAULT 0,
  total_tokens       INTEGER NOT NULL DEFAULT 0,
  results            JSONB NOT NULL DEFAULT '[]'::jsonb,
  error              TEXT,
  created_at         TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS eval_runs_project_created_idx
  ON tasklattice.eval_runs (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS eval_runs_project_dataset_created_idx
  ON tasklattice.eval_runs (project_id, dataset_id, created_at DESC);

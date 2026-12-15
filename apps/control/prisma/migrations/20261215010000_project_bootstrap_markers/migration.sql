-- Declarative tombstone markers for Project-scoped built-in resources.
-- Once a marker is recorded as 'applied' or 'dismissed', the Project Reconciler
-- will not recreate resources that an administrator intentionally deleted.

CREATE TABLE IF NOT EXISTS tasklattice.project_bootstrap_markers (
  project_id   TEXT NOT NULL REFERENCES tasklattice.projects(id) ON DELETE CASCADE,
  marker_key   TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'dismissed')),
  applied_at   TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  dismissed_at TIMESTAMPTZ(6),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, marker_key)
);

CREATE INDEX IF NOT EXISTS project_bootstrap_markers_key_status_idx
  ON tasklattice.project_bootstrap_markers (marker_key, status);

-- Backfill markers for any existing default Codex ops Agent in proj1.
INSERT INTO tasklattice.project_bootstrap_markers (
  project_id,
  marker_key,
  status,
  applied_at,
  dismissed_at,
  updated_at
)
SELECT
  a.project_id,
  'default_codex_ops_agent',
  CASE WHEN a.deleted_at IS NULL THEN 'applied' ELSE 'dismissed' END,
  COALESCE(a.created_at, NOW()),
  a.deleted_at,
  NOW()
FROM tasklattice.agents a
WHERE a.creation_idempotency_key = 'sre-k8s-readonly-codex'
ON CONFLICT (project_id, marker_key) DO NOTHING;

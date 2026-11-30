ALTER TYPE tasklattice.memory_runtime_type ADD VALUE 'openclaw';
-- Runtime source constraints
ALTER TABLE tasklattice.project_runs
  DROP CONSTRAINT project_runs_agent_platform_check,
  DROP CONSTRAINT project_runs_source_check;
ALTER TABLE tasklattice.project_runs
  ADD CONSTRAINT project_runs_agent_platform_check CHECK (agent_platform IN ('hermes', 'openclaw', 'pi', 'codex', 'claude', 'expert-agent')),
  ADD CONSTRAINT project_runs_source_check CHECK (source IN ('hermes', 'openclaw', 'pi', 'codex', 'claude', 'expert-agent', 'expert-agent-evaluation'));

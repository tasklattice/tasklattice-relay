ALTER TYPE tasklattice.memory_runtime_type ADD VALUE 'codex';
-- Runtime source constraints
ALTER TABLE tasklattice.project_runs
  DROP CONSTRAINT project_runs_agent_platform_check,
  DROP CONSTRAINT project_runs_source_check;
ALTER TABLE tasklattice.project_runs
  ADD CONSTRAINT project_runs_agent_platform_check CHECK (agent_platform IN ('hermes', 'pi', 'codex', 'expert-agent')),
  ADD CONSTRAINT project_runs_source_check CHECK (source IN ('hermes', 'pi', 'codex', 'expert-agent', 'expert-agent-evaluation'));

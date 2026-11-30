BEGIN;
ALTER TABLE tasklattice.memory_bindings
  ALTER COLUMN runtime_type TYPE TEXT USING runtime_type::TEXT;
DROP TYPE tasklattice.memory_runtime_type;
CREATE TYPE tasklattice.memory_runtime_type AS ENUM ('hermes', 'pi');
ALTER TABLE tasklattice.memory_bindings
  ALTER COLUMN runtime_type TYPE tasklattice.memory_runtime_type
  USING runtime_type::tasklattice.memory_runtime_type;
-- Runtime source constraints
ALTER TABLE tasklattice.project_runs
  DROP CONSTRAINT project_runs_agent_platform_check,
  DROP CONSTRAINT project_runs_source_check;
ALTER TABLE tasklattice.project_runs
  ADD CONSTRAINT project_runs_agent_platform_check CHECK (agent_platform IN ('hermes', 'pi', 'expert-agent')),
  ADD CONSTRAINT project_runs_source_check CHECK (source IN ('hermes', 'pi', 'expert-agent', 'expert-agent-evaluation'));
COMMIT;

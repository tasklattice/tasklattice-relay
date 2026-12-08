ALTER TABLE tasklattice.projects DROP COLUMN personal_hermes_template_instance_id;
ALTER TABLE tasklattice.projects ADD COLUMN personal_hermes_config JSONB;

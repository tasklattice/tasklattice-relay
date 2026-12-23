ALTER TABLE "tasklattice"."platform_settings"
  ADD COLUMN IF NOT EXISTS "oidc_group_prefix" TEXT NOT NULL DEFAULT 'TALI_';

ALTER TABLE "tasklattice"."external_role_bindings"
  DROP CONSTRAINT IF EXISTS "external_role_bindings_subject_path_check";

ALTER TABLE "tasklattice"."external_role_bindings"
  DROP CONSTRAINT IF EXISTS "external_role_bindings_subject_value_check";

ALTER TABLE "tasklattice"."external_role_bindings"
  ADD CONSTRAINT "external_role_bindings_subject_value_check"
  CHECK (length(btrim("subject_value")) > 0);

DELETE FROM "tasklattice"."external_role_bindings"
  WHERE "subject_value" LIKE '/tali/%';

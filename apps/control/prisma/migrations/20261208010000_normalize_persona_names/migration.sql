-- Normalize legacy Persona names (e.g. "General Purpose", "HR") to RFC 1123 DNS labels
-- and strip retired built-in skill IDs from defaultSkillIds.
UPDATE tasklattice.agent_specializations
SET
  payload = jsonb_set(
    payload,
    '{name}',
    to_jsonb(
      COALESCE(
        NULLIF(
          LEFT(
            TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER(COALESCE(payload->>'name', '')), '[^a-z0-9]+', '-', 'g')),
            63
          ),
          ''
        ),
        LOWER(id)
      )
    ),
    true
  ),
  updated_at = NOW()
WHERE
  deleted_at IS NULL
  AND (
    COALESCE(payload->>'name', '') !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
    OR CHAR_LENGTH(COALESCE(payload->>'name', '')) < 2
  );

UPDATE tasklattice.agent_specializations
SET
  payload = jsonb_set(
    payload,
    '{defaultSkillIds}',
    COALESCE(
      (
        SELECT jsonb_agg(skill_id)
        FROM jsonb_array_elements_text(COALESCE(payload->'defaultSkillIds', '[]'::jsonb)) AS skill_id
        WHERE skill_id <> 'onboarding-guidance'
      ),
      '[]'::jsonb
    ),
    true
  ),
  updated_at = NOW()
WHERE
  deleted_at IS NULL
  AND COALESCE(payload->'defaultSkillIds', '[]'::jsonb) @> '["onboarding-guidance"]'::jsonb;

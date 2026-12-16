BEGIN;

-- The original seed used the policy name as its ID. Both instance bindings
-- and policy version keys follow the primary key via ON UPDATE CASCADE.
UPDATE tasklattice.access_policies
SET id = gen_random_uuid()::text
WHERE id = 'self-k8s-readonly' AND payload->>'createdBy' = 'system:setup';

UPDATE tasklattice.access_policies
SET payload = jsonb_set(payload, '{id}', to_jsonb(id))
WHERE payload->>'id' = 'self-k8s-readonly' AND id <> 'self-k8s-readonly';

UPDATE tasklattice.access_policy_versions
SET payload = jsonb_set(jsonb_set(payload, '{policyId}', to_jsonb(policy_id)),
                        '{snapshot,id}', to_jsonb(policy_id))
WHERE payload->>'policyId' = 'self-k8s-readonly' AND policy_id <> 'self-k8s-readonly';

-- Keep the prompt, capabilities, and routing of existing inspector cards.
UPDATE tasklattice.agent_catalog
SET payload = payload #- '{configuration,defaultAccessPolicyIds}'
WHERE id = 'sre-k8s-readonly-codex'
  AND payload->>'source' = 'BUILT_IN'
  AND payload #> '{configuration,defaultAccessPolicyIds}' IS NOT NULL;

COMMIT;

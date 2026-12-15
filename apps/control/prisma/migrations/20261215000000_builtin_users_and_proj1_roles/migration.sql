-- Ensure the built-in local administrator holds all five Project roles in the
-- default Project (proj1 / tp-v3i65n4c7jslo) and seed the built-in local end
-- user (user1 / local-user1) with ROLE_USER in the same Project.
--
-- Statements are guarded and idempotent so both fresh installations and
-- existing deployments upgrading from earlier releases converge safely.

INSERT INTO tasklattice.project_member_role_assignments (
  project_id,
  user_id,
  role,
  assigned_at,
  manual_assignment,
  external_assignment_active
)
SELECT
  p.id,
  u.id,
  r.role::tasklattice.project_role,
  NOW(),
  true,
  false
FROM tasklattice.projects p
JOIN tasklattice.users u ON u.id = 'local-admin'
CROSS JOIN (
  VALUES ('admin'), ('developer'), ('user'), ('reviewer'), ('auditor')
) AS r(role)
WHERE p.id = 'tp-v3i65n4c7jslo'
  AND p.deleted_at IS NULL
ON CONFLICT (project_id, user_id, role) DO NOTHING;

INSERT INTO tasklattice.users (
  id,
  username,
  email,
  display_name,
  created_at,
  updated_at,
  timezone,
  theme,
  email_verified,
  image,
  system_role,
  status,
  language,
  external_platform_administrator
)
SELECT
  'local-user1',
  'user1',
  'user1@tasklattice.local',
  'Project User',
  NOW(),
  NOW(),
  'UTC',
  'system',
  true,
  NULL,
  'user'::tasklattice.system_role,
  'active'::tasklattice.user_status,
  'en-US',
  false
WHERE EXISTS (
  SELECT 1
  FROM tasklattice.projects
  WHERE id = 'tp-v3i65n4c7jslo'
    AND deleted_at IS NULL
)
  AND NOT EXISTS (
    SELECT 1
    FROM tasklattice.users
    WHERE id = 'local-user1'
       OR username = 'user1'
       OR email = 'user1@tasklattice.local'
  );

INSERT INTO tasklattice.department_members (
  department_id,
  user_id,
  status,
  joined_at,
  role,
  manual_access,
  external_access_active
)
SELECT
  p.department_id,
  u.id,
  'active',
  NOW(),
  'member'::tasklattice.department_role,
  true,
  false
FROM tasklattice.projects p
JOIN tasklattice.users u ON u.id = 'local-user1'
WHERE p.id = 'tp-v3i65n4c7jslo'
  AND p.deleted_at IS NULL
  AND p.department_id IS NOT NULL
ON CONFLICT (department_id, user_id) DO NOTHING;

INSERT INTO tasklattice.project_members (
  project_id,
  user_id,
  role,
  joined_at,
  manual_access,
  external_access_active
)
SELECT
  p.id,
  u.id,
  'user'::tasklattice.project_role,
  NOW(),
  true,
  false
FROM tasklattice.projects p
JOIN tasklattice.users u ON u.id = 'local-user1'
WHERE p.id = 'tp-v3i65n4c7jslo'
  AND p.deleted_at IS NULL
ON CONFLICT (project_id, user_id) DO NOTHING;

INSERT INTO tasklattice.project_member_role_assignments (
  project_id,
  user_id,
  role,
  assigned_at,
  manual_assignment,
  external_assignment_active
)
SELECT
  p.id,
  u.id,
  'user'::tasklattice.project_role,
  NOW(),
  true,
  false
FROM tasklattice.projects p
JOIN tasklattice.users u ON u.id = 'local-user1'
WHERE p.id = 'tp-v3i65n4c7jslo'
  AND p.deleted_at IS NULL
ON CONFLICT (project_id, user_id, role) DO NOTHING;

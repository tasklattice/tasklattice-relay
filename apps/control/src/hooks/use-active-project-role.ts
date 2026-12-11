import { useAccessContext } from "@/components/auth/access-context-provider";

export function useActiveProjectRole(projectId: string) {
  const { active } = useAccessContext();
  return active?.level === "project" && active.resourceId === projectId
    ? active.roleId
    : null;
}

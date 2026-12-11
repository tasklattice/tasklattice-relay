import { useAccessContext } from "@/components/auth/access-context-provider";

export function useIsAgentDeveloper(projectId: string): boolean {
  const { active } = useAccessContext();
  return active?.level === "project"
    && active.resourceId === projectId
    && active.roleId === "ROLE_AGENT_DEVELOPER";
}

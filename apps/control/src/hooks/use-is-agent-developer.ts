import { useActiveProjectRole } from "@/hooks/use-active-project-role";

export function useIsAgentDeveloper(projectId: string): boolean {
  return useActiveProjectRole(projectId) === "ROLE_AGENT_DEVELOPER";
}

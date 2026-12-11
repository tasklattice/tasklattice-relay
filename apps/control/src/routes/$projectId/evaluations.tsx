import { createFileRoute, Navigate } from "@tanstack/react-router";
import { DeveloperEvaluationsHub } from "@/features/evaluations/evaluations-hub";
import { useIsAgentDeveloper } from "@/hooks/use-is-agent-developer";

export const Route = createFileRoute("/$projectId/evaluations")({
  component: ProjectEvaluationsPage,
});

function ProjectEvaluationsPage() {
  const { projectId } = Route.useParams();
  if (!useIsAgentDeveloper(projectId)) {
    return <Navigate to="/$projectId" params={{ projectId }} replace />;
  }
  return <DeveloperEvaluationsHub projectId={projectId} />;
}

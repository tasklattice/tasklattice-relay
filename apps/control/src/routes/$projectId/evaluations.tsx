import { createFileRoute } from "@tanstack/react-router";
import { DeveloperEvaluationsHub } from "@/features/evaluations/evaluations-hub";

export const Route = createFileRoute("/$projectId/evaluations")({
  component: ProjectEvaluationsPage,
});

function ProjectEvaluationsPage() {
  const { projectId } = Route.useParams();
  return <DeveloperEvaluationsHub projectId={projectId} />;
}

import { createFileRoute, Navigate } from "@tanstack/react-router";
import { z } from "zod";
import { useAccessContext } from "@/components/auth/access-context-provider";
import { hermesChatRoute } from "@/features/works/hermes-chat-route";
import { WorkPage } from "@/features/works/work-page";
export const Route = createFileRoute("/$projectId/works")({
  validateSearch: z.object({ work: z.string().uuid().optional(), section: z.literal("groups").optional() }),
  component: WorksRoute,
});

function WorksRoute() {
  const { projectId } = Route.useParams();
  const { work } = Route.useSearch();
  const { active } = useAccessContext();
  if (!work && active?.level === "project"
    && active.resourceId === projectId && active.roleId === "ROLE_USER") {
    return <Navigate to={hermesChatRoute} params={{ projectId, conversationId: undefined }} replace />;
  }
  return <WorkPage />;
}

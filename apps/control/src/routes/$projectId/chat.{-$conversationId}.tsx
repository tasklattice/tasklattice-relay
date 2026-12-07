import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAccessContext } from "@/components/auth/access-context-provider";

export const Route = createFileRoute("/$projectId/chat/{-$conversationId}")({
  component: PersonalChatRoute,
});

function PersonalChatRoute() {
  const { projectId } = Route.useParams();
  const { active } = useAccessContext();
  if (active?.level !== "project" || active.resourceId !== projectId || active.roleId !== "ROLE_USER") {
    return <Navigate to="/$projectId" params={{ projectId }} replace />;
  }
  // The shell keeps the personal chat mounted alongside work group routes.
  return null;
}

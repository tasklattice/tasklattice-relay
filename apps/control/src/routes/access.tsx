import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AccessContextSelection } from "@/components/auth/access-context-selection";

export const Route = createFileRoute("/access")({
  component: AccessPage,
  validateSearch: z.object({
    redirect: z.string().optional(),
  }),
});

function AccessPage() {
  return <AccessContextSelection redirect={Route.useSearch().redirect} />;
}

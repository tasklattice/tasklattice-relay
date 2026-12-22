import { definePlugin } from "nitro";
import { createStructuredLogger, serializeError } from "../infra/observability/structured-logger";
import { seedAgentCatalogForExistingProjects } from "../domains/agent-garden/seed-agent-catalog";
import { DEFAULT_K8S_READONLY_PROJECT_ID } from "../domains/agent-garden/k8s-readonly-codex-seed";
import { triggerProjectBuiltinReconcile } from "../domains/projects/project-reconciler";
import { prisma } from "../infra/db/prisma";

const logger = createStructuredLogger("control");

export default definePlugin(() => {
  void seedAgentCatalogForExistingProjects(prisma())
    .then(({ projects, records }) => {
      logger.log("info", "catalog.seed_completed", { projects, records });
      triggerProjectBuiltinReconcile(
        prisma(),
        DEFAULT_K8S_READONLY_PROJECT_ID,
        "startup",
      );
    })
    .catch((error) => {
      logger.log("error", "catalog.seed_failed", serializeError(error));
    });
});

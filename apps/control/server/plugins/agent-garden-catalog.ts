import { definePlugin } from "nitro";
import { createStructuredLogger, serializeError } from "../observability/structured-logger";
import { seedAgentCatalogForExistingProjects } from "../agent-garden/seed-agent-catalog";
import {
  DEFAULT_K8S_READONLY_PROJECT_ID,
  ensureDefaultK8sReadonlyCodexInstance,
} from "../agent-garden/k8s-readonly-codex-seed";
import { prisma } from "../db/prisma";

const logger = createStructuredLogger("control");

export default definePlugin(() => {
  void seedAgentCatalogForExistingProjects(prisma())
    .then(async ({ projects, records }) => {
      logger.log("info", "catalog.seed_completed", { projects, records });
      try {
        const deployed = await ensureDefaultK8sReadonlyCodexInstance(
          prisma(),
          DEFAULT_K8S_READONLY_PROJECT_ID,
        );
        if (deployed) {
          logger.log("info", "catalog.default_codex_ops_deployed", {
            projectId: DEFAULT_K8S_READONLY_PROJECT_ID,
          });
        }
      } catch (error) {
        logger.log("warning", "catalog.default_codex_ops_skipped", {
          projectId: DEFAULT_K8S_READONLY_PROJECT_ID,
          ...serializeError(error),
        });
      }
    })
    .catch((error) => {
      logger.log("error", "catalog.seed_failed", serializeError(error));
    });
});

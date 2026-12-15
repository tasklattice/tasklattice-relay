import type { PrismaClient } from "../generated/prisma/client";
import { AgentGardenStore } from "../agent-garden/agent-garden-store";
import { databaseAgentCatalog } from "../agent-garden/database-agent-catalog";
import {
  DEFAULT_K8S_READONLY_PROJECT_ID,
  ensureDefaultK8sReadonlyCodexInstance,
  ensureK8sReadonlyCodexBlueprint,
  K8S_READONLY_CARD_ID,
  type DefaultCodexInstanceCreator,
} from "../agent-garden/k8s-readonly-codex-seed";
import {
  createStructuredLogger,
  serializeError,
  type StructuredLogger,
} from "../observability/structured-logger";
import type { ProjectRuntimeTargetService } from "./project-runtime-target-service";

export const BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS = "default_codex_ops_agent";

export type BootstrapMarkerStatus = "applied" | "dismissed";

export interface ProjectBuiltinReconcileResult {
  catalogRecords: number;
  blueprintCreated: boolean;
  defaultCodexOpsDeployed: boolean;
  defaultCodexOpsSkippedReason?: "marker_present" | "not_default_project" | "not_ready";
}

export async function getProjectBootstrapMarker(
  database: PrismaClient,
  projectId: string,
  markerKey: string,
): Promise<{ status: string } | null> {
  return database.projectBootstrapMarker.findUnique({
    where: { projectId_markerKey: { projectId, markerKey } },
    select: { status: true },
  });
}

export async function recordProjectBootstrapMarker(
  database: PrismaClient,
  projectId: string,
  markerKey: string,
  status: BootstrapMarkerStatus = "applied",
): Promise<void> {
  const now = new Date();
  await database.projectBootstrapMarker.createMany({
    data: [
      {
        projectId,
        markerKey,
        status,
        appliedAt: now,
        ...(status === "dismissed" ? { dismissedAt: now } : {}),
        updatedAt: now,
      },
    ],
    skipDuplicates: true,
  });
  if (status === "dismissed") {
    await database.projectBootstrapMarker.updateMany({
      where: { projectId, markerKey },
      data: { status: "dismissed", dismissedAt: now, updatedAt: now },
    });
  }
}

export async function dismissProjectBootstrapMarker(
  database: PrismaClient,
  projectId: string,
  markerKey: string,
): Promise<void> {
  await recordProjectBootstrapMarker(database, projectId, markerKey, "dismissed");
}

export class ProjectReconciler {
  private readonly logger: StructuredLogger;

  constructor(
    private readonly db: PrismaClient,
    private readonly runtimeTargets?: Pick<ProjectRuntimeTargetService, "ensureProjectNamespace">,
    logger?: StructuredLogger,
  ) {
    this.logger = logger ?? createStructuredLogger("project-reconciler");
  }

  async reconcileRuntimeNamespace(projectId: string): Promise<boolean> {
    if (!this.runtimeTargets) return false;
    return this.runtimeTargets.ensureProjectNamespace(projectId);
  }

  async reconcileBuiltinResources(
    projectId: string,
    options?: {
      createDefaultCodexInstance?: DefaultCodexInstanceCreator;
      targetDefaultProjectId?: string;
    },
  ): Promise<ProjectBuiltinReconcileResult> {
    const targetProjectId = options?.targetDefaultProjectId ?? DEFAULT_K8S_READONLY_PROJECT_ID;
    const catalogRecords = await new AgentGardenStore(projectId, this.db).ensureAgents(
      databaseAgentCatalog,
    );
    const blueprint = await ensureK8sReadonlyCodexBlueprint(this.db, projectId);
    const blueprintCreated = Boolean(blueprint?.created);

    if (projectId !== targetProjectId) {
      return {
        catalogRecords,
        blueprintCreated,
        defaultCodexOpsDeployed: false,
        defaultCodexOpsSkippedReason: "not_default_project",
      };
    }

    // Fast-path tombstone check (single PK lookup): never recreate an applied
    // or admin-dismissed default Agent.
    const existingMarker = await getProjectBootstrapMarker(
      this.db,
      projectId,
      BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS,
    );
    if (existingMarker) {
      return {
        catalogRecords,
        blueprintCreated,
        defaultCodexOpsDeployed: false,
        defaultCodexOpsSkippedReason: "marker_present",
      };
    }

    const deployed = await ensureDefaultK8sReadonlyCodexInstance(this.db, projectId, {
      targetProjectId,
      ...(options?.createDefaultCodexInstance
        ? { createInstance: options.createDefaultCodexInstance }
        : {}),
    });

    if (deployed) {
      await recordProjectBootstrapMarker(
        this.db,
        projectId,
        BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS,
        "applied",
      );
      return {
        catalogRecords,
        blueprintCreated,
        defaultCodexOpsDeployed: true,
      };
    }

    // If an instance already existed before markers were introduced, backfill the
    // tombstone so subsequent reconciles short-circuit in one PK lookup.
    const preexisting = await this.db.agentRecord.findFirst({
      where: { projectId, creationIdempotencyKey: K8S_READONLY_CARD_ID },
      select: { deletedAt: true },
    });
    if (preexisting) {
      await recordProjectBootstrapMarker(
        this.db,
        projectId,
        BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS,
        preexisting.deletedAt ? "dismissed" : "applied",
      );
      return {
        catalogRecords,
        blueprintCreated,
        defaultCodexOpsDeployed: false,
        defaultCodexOpsSkippedReason: "marker_present",
      };
    }

    return {
      catalogRecords,
      blueprintCreated,
      defaultCodexOpsDeployed: false,
      defaultCodexOpsSkippedReason: "not_ready",
    };
  }

  async reconcile(projectId: string): Promise<{
    runtimeReconciled: boolean;
    builtin: ProjectBuiltinReconcileResult | null;
  }> {
    const runtimeReconciled = await this.reconcileRuntimeNamespace(projectId);
    let builtin: ProjectBuiltinReconcileResult | null = null;
    try {
      builtin = await this.reconcileBuiltinResources(projectId);
    } catch (error) {
      this.logger.log("warning", "project.reconcile.builtin_failed", {
        projectId,
        ...serializeError(error),
      });
    }
    return { runtimeReconciled, builtin };
  }
}

export function triggerProjectBuiltinReconcile(
  database: PrismaClient,
  projectId: string,
  trigger: "startup" | "project-routing" | "department-routing",
): void {
  if (projectId !== DEFAULT_K8S_READONLY_PROJECT_ID) return;
  const logger = createStructuredLogger("project-reconciler");
  void new ProjectReconciler(database, undefined, logger)
    .reconcileBuiltinResources(projectId)
    .then((result) => {
      if (result.defaultCodexOpsDeployed) {
        logger.log("info", "project.reconcile.default_codex_ops_deployed", {
          projectId,
          trigger,
        });
      }
    })
    .catch((error) => {
      logger.log("warning", "project.reconcile.builtin_failed", {
        projectId,
        trigger,
        ...serializeError(error),
      });
    });
}

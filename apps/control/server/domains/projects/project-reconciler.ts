import type { Prisma, PrismaClient } from "../../infra/generated/prisma/client";
import { ensureBuiltinMcpServers } from "../mcp/builtin-mcp-reconciler";
import { ensureAllBuiltinSpecialistBlueprints } from "../agent-garden/builtin-specialist-blueprints";
import {
  DEFAULT_K8S_READONLY_PROJECT_ID,
  ensureDefaultK8sReadonlyCodexInstance,
  K8S_READONLY_CARD_ID,
  LEGACY_K8S_READONLY_CARD_ID,
  type DefaultCodexInstanceCreator,
} from "../agent-garden/k8s-readonly-codex-seed";
import { durableMemoryAvailableForProject } from "../memories/durable-memory-feature";
import {
  createStructuredLogger,
  serializeError,
  type StructuredLogger,
} from "../../infra/observability/structured-logger";
import { ProjectStore } from "./project-store";
import type { ProjectRuntimeTargetService } from "./project-runtime-target-service";

export const BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS = "default_codex_ops_agent";
export const BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES = "default_personal_hermes";
export const DEFAULT_PERSONAL_HERMES_PERSONA_ID = "general-purpose";

export type BootstrapMarkerStatus = "applied" | "dismissed";

export interface ProjectBuiltinReconcileResult {
  catalogRecords: number;
  blueprintCreated: boolean;
  defaultPersonalHermesConfigured: boolean;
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

  async ensureDefaultPersonalHermes(projectId: string): Promise<boolean> {
    const existingMarker = await getProjectBootstrapMarker(
      this.db,
      projectId,
      BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
    );
    if (existingMarker) return false;

    const project = await this.db.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { personalHermesConfig: true },
    });
    if (!project) return false;

    // Backfill marker if an admin already configured Personal Hermes manually.
    if (project.personalHermesConfig !== null) {
      await recordProjectBootstrapMarker(
        this.db,
        projectId,
        BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
        "applied",
      );
      return false;
    }

    const store = new ProjectStore(projectId, this.db);
    const personas = await store.listAgentSpecializations();
    const defaultPersona =
      personas.find((item) => item.id === DEFAULT_PERSONAL_HERMES_PERSONA_ID)
      ?? personas[0];
    if (!defaultPersona) return false;

    const durableAvailable = await durableMemoryAvailableForProject(projectId, store);
    const defaultConfig = {
      personaId: defaultPersona.id,
      modelRoutingId: null,
      memory: durableAvailable ? "durable" : "native",
    } as const;

    await this.db.project.update({
      where: { id: projectId },
      data: {
        personalHermesConfig: defaultConfig as unknown as Prisma.InputJsonValue,
      },
    });
    await recordProjectBootstrapMarker(
      this.db,
      projectId,
      BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
      "applied",
    );
    return true;
  }

  async reconcileBuiltinResources(
    projectId: string,
    options?: {
      createDefaultCodexInstance?: DefaultCodexInstanceCreator;
      targetDefaultProjectId?: string;
    },
  ): Promise<ProjectBuiltinReconcileResult> {
    const targetProjectId = options?.targetDefaultProjectId ?? DEFAULT_K8S_READONLY_PROJECT_ID;
    const { createdCount } = await ensureAllBuiltinSpecialistBlueprints(this.db, projectId);
    await ensureBuiltinMcpServers(this.db, projectId).catch(() => undefined);
    const blueprintCreated = createdCount > 0;
    const catalogRecords = createdCount;
    const defaultPersonalHermesConfigured = await this.ensureDefaultPersonalHermes(projectId);

    if (projectId !== targetProjectId) {
      return {
        catalogRecords,
        blueprintCreated,
        defaultPersonalHermesConfigured,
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
        defaultPersonalHermesConfigured,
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
        defaultPersonalHermesConfigured,
        defaultCodexOpsDeployed: true,
      };
    }

    // If an instance already existed before markers were introduced, backfill the
    // tombstone so subsequent reconciles short-circuit in one PK lookup.
    const preexisting = await this.db.agentRecord.findFirst({
      where: {
        projectId,
        creationIdempotencyKey: { in: [K8S_READONLY_CARD_ID, LEGACY_K8S_READONLY_CARD_ID] },
      },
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
        defaultPersonalHermesConfigured,
        defaultCodexOpsDeployed: false,
        defaultCodexOpsSkippedReason: "marker_present",
      };
    }

    return {
      catalogRecords,
      blueprintCreated,
      defaultPersonalHermesConfigured,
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

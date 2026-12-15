import type { PrismaClient } from "../generated/prisma/client";
import { AgentGardenStore } from "./agent-garden-store";
import { databaseAgentCatalog } from "./database-agent-catalog";
import { ensureK8sReadonlyCodexBlueprint } from "./k8s-readonly-codex-seed";

export interface AgentCatalogSeedResult {
  projects: number;
  records: number;
}

export async function seedAgentCatalogForExistingProjects(
  database: PrismaClient,
): Promise<AgentCatalogSeedResult> {
  const projects = await database.project.findMany({
    where: { deletedAt: null },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  let records = 0;

  for (const project of projects) {
    records += await new AgentGardenStore(
      project.id,
      database,
    ).ensureAgents(databaseAgentCatalog);
    if ((await ensureK8sReadonlyCodexBlueprint(database, project.id))?.created) {
      records += 1;
    }
  }

  return {
    projects: projects.length,
    records,
  };
}

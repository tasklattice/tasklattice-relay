import type { PrismaClient } from "../../infra/generated/prisma/client";
import { ensureBuiltinMcpServers } from "../mcp/builtin-mcp-reconciler";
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
    if ((await ensureK8sReadonlyCodexBlueprint(database, project.id))?.created) {
      records += 1;
    }
    await ensureBuiltinMcpServers(database, project.id, { skipDiscovery: true });
  }

  return {
    projects: projects.length,
    records,
  };
}

import type { PrismaClient } from "../../infra/generated/prisma/client";
import { ensureBuiltinMcpServers } from "../mcp/builtin-mcp-reconciler";
import { ensureAllBuiltinSpecialistBlueprints } from "./builtin-specialist-blueprints";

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
    const { createdCount } = await ensureAllBuiltinSpecialistBlueprints(database, project.id);
    records += createdCount;
    await ensureBuiltinMcpServers(database, project.id, { skipDiscovery: true });
  }

  return {
    projects: projects.length,
    records,
  };
}

import { describe, expect, it } from "vitest";
import { getControlConfig } from "../config/control-config";
import { createTestStore } from "../test/store";
import { databaseAgentCatalog } from "./database-agent-catalog";
import {
  K8S_READONLY_CARD_ID,
  K8S_READONLY_MCP_ID,
  K8S_READONLY_POLICY_ID,
  K8S_READONLY_TOOL_NAMES,
} from "./k8s-readonly-codex-seed";
import { seedAgentCatalogForExistingProjects } from "./seed-agent-catalog";

describe("seedAgentCatalogForExistingProjects", () => {
  it("persists the versioned catalog for every Project idempotently", async () => {
    const project = createTestStore();

    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: databaseAgentCatalog.length,
    });
    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: 0,
    });
    await expect(
      project.database().agentCatalogRecord.count({
        where: { projectId: project.projectId },
      }),
    ).resolves.toBe(databaseAgentCatalog.length);
  });

  it("seeds k8s-readonly-mcp, self-k8s-readonly policy, and sre-k8s-readonly-codex card when enabled", async () => {
    const project = createTestStore();
    const config = getControlConfig();
    const previous = { ...config.k8s_readonly_mcp };
    config.k8s_readonly_mcp = {
      enabled: true,
      endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
      auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
    };

    try {
      await expect(
        seedAgentCatalogForExistingProjects(project.database()),
      ).resolves.toMatchObject({
        projects: 1,
        records: databaseAgentCatalog.length + 1,
      });

      const mcp = await project.getMcpServerDefinition(K8S_READONLY_MCP_ID);
      expect(mcp?.alias).toBe("self_k8s");
      expect(mcp?.status).toBe("HEALTHY");
      expect(mcp?.tools.map((t) => t.name).sort()).toEqual(
        [...K8S_READONLY_TOOL_NAMES].sort(),
      );

      const policy = await project.database().accessPolicyRecord.findUnique({
        where: {
          projectId_id: {
            projectId: project.projectId,
            id: K8S_READONLY_POLICY_ID,
          },
        },
      });
      expect(policy).toBeTruthy();

      const card = await project.database().agentCatalogRecord.findUnique({
        where: {
          projectId_id: {
            projectId: project.projectId,
            id: K8S_READONLY_CARD_ID,
          },
        },
      });
      expect(card).toBeTruthy();

      // Re-running is idempotent
      await expect(
        seedAgentCatalogForExistingProjects(project.database()),
      ).resolves.toMatchObject({
        projects: 1,
        records: 0,
      });
    } finally {
      config.k8s_readonly_mcp = previous;
    }
  });
});

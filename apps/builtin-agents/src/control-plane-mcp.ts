import crypto from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type Request, type Response } from "express";
import { z } from "zod";

const SERVER_INFO = {
  name: "tali-control-plane-mcp",
  version: "1.0.0",
} as const;

const READONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const DESTRUCTIVE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const AGENT_PLATFORMS = ["hermes", "openclaw", "codex", "claude"] as const;

export interface ControlPlaneRestClient {
  request(
    projectId: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options?: {
      query?: Record<string, string | number | undefined>;
      body?: unknown;
    },
  ): Promise<unknown>;
}

export function createControlPlaneRestClient(options: {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
}): ControlPlaneRestClient {
  const normalizedBase = options.baseUrl.replace(/\/+$/, "");
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    async request(projectId, method, path, reqOptions) {
      const url = new URL(
        `${normalizedBase}/api/v1/projects/${encodeURIComponent(projectId)}${path}`,
      );
      if (reqOptions?.query) {
        for (const [key, value] of Object.entries(reqOptions.query)) {
          if (value !== undefined && value !== "") {
            url.searchParams.set(key, String(value));
          }
        }
      }
      const headers: Record<string, string> = {
        authorization: `Bearer ${options.token}`,
        accept: "application/json",
      };
      let body: string | undefined;
      if (reqOptions?.body !== undefined) {
        headers["content-type"] = "application/json";
        body = JSON.stringify(reqOptions.body);
      }

      const response = await fetchFn(url.toString(), {
        method,
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });

      const text = await response.text();
      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      }
      if (!response.ok) {
        const detail =
          parsed && typeof parsed === "object" && "detail" in parsed && typeof (parsed as { detail: unknown }).detail === "string"
            ? (parsed as { detail: string }).detail
            : `Control Plane API ${method} ${path} failed (${response.status}).`;
        throw new Error(detail);
      }
      return parsed ?? { ok: true, status: response.status };
    },
  };
}

function toolJson(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createControlPlaneMcpServer(
  projectId: string,
  client: ControlPlaneRestClient,
): McpServer {
  const server = new McpServer(SERVER_INFO);

  // 1. project.overview
  server.registerTool(
    "project_get_overview",
    {
      title: "Get Project Overview",
      description: "Get active Project health, run activity, spend summary, and resource counters.",
      inputSchema: {
        range: z.enum(["24h", "7d", "30d"]).optional(),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ range }) =>
      toolJson(await client.request(projectId, "GET", "/overview", { query: { range } })),
  );

  server.registerTool(
    "catalog_list_resources",
    {
      title: "List Project Catalog Resources",
      description: "List Skills, MCP Servers, Vector Databases, and Agent Specializations configured in this Project.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => toolJson(await client.request(projectId, "GET", "/catalog")),
  );

  // 2. project.governance
  server.registerTool(
    "model_routing_list",
    {
      title: "List Model Routings",
      description: "List Model Routings available in this Project.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => toolJson(await client.request(projectId, "GET", "/model-routings")),
  );

  server.registerTool(
    "access_policy_list",
    {
      title: "List Access Policies",
      description: "List Access Policies governing MCP tools and capabilities in this Project.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => toolJson(await client.request(projectId, "GET", "/access-policies")),
  );

  // 3. project.agents
  server.registerTool(
    "agent_list",
    {
      title: "List Agent Instances",
      description: "List Agent instances in this Project with status, platform, serving mode, and bindings.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => toolJson(await client.request(projectId, "GET", "/instances")),
  );

  server.registerTool(
    "agent_get",
    {
      title: "Get Agent Instance",
      description: "Get full configuration and status for a single Agent instance.",
      inputSchema: {
        instanceId: z.string().trim().min(1).max(120),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ instanceId }) =>
      toolJson(await client.request(projectId, "GET", `/instances/${encodeURIComponent(instanceId)}`)),
  );

  server.registerTool(
    "agent_create",
    {
      title: "Create Agent Instance",
      description: "Provision a new Agent instance in this Project.",
      inputSchema: {
        name: z.string().trim().min(2).max(120),
        agentPlatform: z.enum(AGENT_PLATFORMS).default("hermes"),
        servingMode: z.enum(["interactive", "service", "hybrid"]).optional(),
        description: z.string().trim().max(500).optional(),
        modelRoutingId: z.string().trim().min(1).max(120).optional(),
        runtimePolicyId: z.string().trim().min(1).max(120).optional(),
        systemPrompt: z.string().max(16_000).optional(),
        skillIds: z.array(z.string().trim().min(1)).max(50).optional(),
        mcpServerIds: z.array(z.string().trim().min(1)).max(25).optional(),
        accessPolicyIds: z.array(z.string().trim().min(1)).max(25).optional(),
        knowledgeSourceIds: z.array(z.string().trim().min(1)).max(25).optional(),
        durableMemoryEnabled: z.boolean().optional(),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async (input) =>
      toolJson(await client.request(projectId, "POST", "/instances", { body: input })),
  );

  server.registerTool(
    "agent_update_access_policies",
    {
      title: "Update Agent Access Policies",
      description: "Replace the Access Policy bindings attached to an Agent instance.",
      inputSchema: {
        instanceId: z.string().trim().min(1).max(120),
        accessPolicyIds: z.array(z.string().trim().min(1)).max(25),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ instanceId, accessPolicyIds }) =>
      toolJson(
        await client.request(
          projectId,
          "PUT",
          `/instances/${encodeURIComponent(instanceId)}/access-policies`,
          { body: { accessPolicyIds } },
        ),
      ),
  );

  server.registerTool(
    "agent_delete",
    {
      title: "Delete Agent Instance",
      description: "Destroy an Agent instance and release its sandbox runtime.",
      inputSchema: {
        instanceId: z.string().trim().min(1).max(120),
      },
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ instanceId }) =>
      toolJson(await client.request(projectId, "DELETE", `/instances/${encodeURIComponent(instanceId)}`)),
  );

  // 4. project.memories
  server.registerTool(
    "memory_list",
    {
      title: "List Durable Memories",
      description: "List Durable Memory resources in this Project.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => toolJson(await client.request(projectId, "GET", "/memories")),
  );

  server.registerTool(
    "memory_get",
    {
      title: "Get Durable Memory",
      description: "Get details and bindings of a Durable Memory resource.",
      inputSchema: {
        memoryId: z.string().trim().min(1).max(120),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ memoryId }) =>
      toolJson(await client.request(projectId, "GET", `/memories/${encodeURIComponent(memoryId)}`)),
  );

  server.registerTool(
    "memory_create",
    {
      title: "Create Durable Memory",
      description: "Provision a new Durable Memory resource in this Project.",
      inputSchema: {
        name: z.string().trim().min(2).max(120),
        description: z.string().trim().max(500).optional(),
        runtimeType: z.enum(["HINDSIGHT"]).default("HINDSIGHT"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async (input) =>
      toolJson(await client.request(projectId, "POST", "/memories", { body: input })),
  );

  server.registerTool(
    "memory_rename",
    {
      title: "Rename Durable Memory",
      description: "Rename or update the description of a Durable Memory resource.",
      inputSchema: {
        memoryId: z.string().trim().min(1).max(120),
        name: z.string().trim().min(2).max(120),
        description: z.string().trim().max(500).optional(),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ memoryId, name, description }) =>
      toolJson(
        await client.request(
          projectId,
          "PATCH",
          `/memories/${encodeURIComponent(memoryId)}`,
          { body: { name, ...(description !== undefined ? { description } : {}) } },
        ),
      ),
  );

  server.registerTool(
    "memory_bind_agent",
    {
      title: "Bind Agent to Durable Memory",
      description: "Attach an existing Agent instance to a Durable Memory resource.",
      inputSchema: {
        memoryId: z.string().trim().min(1).max(120),
        agentId: z.string().trim().min(1).max(120),
        accessMode: z.enum(["READ_WRITE", "READ_ONLY"]).default("READ_WRITE"),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ memoryId, agentId, accessMode }) =>
      toolJson(
        await client.request(
          projectId,
          "POST",
          `/memories/${encodeURIComponent(memoryId)}/bindings`,
          { body: { agentId, accessMode } },
        ),
      ),
  );

  server.registerTool(
    "memory_unbind_agent",
    {
      title: "Unbind Agent from Durable Memory",
      description: "Detach an Agent binding from a Durable Memory resource.",
      inputSchema: {
        memoryId: z.string().trim().min(1).max(120),
        bindingId: z.string().trim().min(1).max(120),
      },
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ memoryId, bindingId }) =>
      toolJson(
        await client.request(
          projectId,
          "DELETE",
          `/memories/${encodeURIComponent(memoryId)}/bindings/${encodeURIComponent(bindingId)}`,
        ),
      ),
  );

  server.registerTool(
    "memory_list_items",
    {
      title: "List Durable Memory Items",
      description: "List facts, experiences, or insights stored in a Durable Memory resource.",
      inputSchema: {
        memoryId: z.string().trim().min(1).max(120),
        kind: z.enum(["facts", "experiences", "insights"]).default("facts"),
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ memoryId, kind, limit }) =>
      toolJson(
        await client.request(
          projectId,
          "GET",
          `/memories/${encodeURIComponent(memoryId)}/${kind}`,
          { query: { limit } },
        ),
      ),
  );

  server.registerTool(
    "memory_delete",
    {
      title: "Delete Durable Memory",
      description: "Delete a Durable Memory resource from this Project.",
      inputSchema: {
        memoryId: z.string().trim().min(1).max(120),
      },
      annotations: DESTRUCTIVE_ANNOTATIONS,
    },
    async ({ memoryId }) =>
      toolJson(await client.request(projectId, "DELETE", `/memories/${encodeURIComponent(memoryId)}`)),
  );

  return server;
}

function bearerAuth(expectedToken: string) {
  const expectedBuf = Buffer.from(`Bearer ${expectedToken}`, "utf8");
  return (req: Request, res: Response, next: () => void) => {
    const header = req.header("authorization") ?? "";
    const actualBuf = Buffer.from(header, "utf8");
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized" },
        id: null,
      });
      return;
    }
    next();
  };
}

export function createControlPlaneMcpApp(options: {
  mcpToken: string;
  client: ControlPlaneRestClient;
  defaultProjectId?: string;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  app.get("/healthz", (_req, res) => {
    res.status(200).json({ service: SERVER_INFO.name, status: "ok" });
  });

  const authMiddleware = bearerAuth(options.mcpToken);

  const handleMcp = async (req: Request, res: Response) => {
    const rawProjectId =
      (typeof req.params.projectId === "string" && req.params.projectId.trim()) ||
      req.header("x-tali-project-id")?.trim() ||
      options.defaultProjectId?.trim() ||
      "";
    if (!rawProjectId) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32602,
          message: "Project ID is required via /mcp/:projectId, x-tali-project-id header, or CONTROL_PLANE_PROJECT_ID.",
        },
        id: null,
      });
      return;
    }

    const server = createControlPlaneMcpServer(rawProjectId, options.client);
    const transport = new StreamableHTTPServerTransport();
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("Failed to handle control-plane-mcp request.", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    } finally {
      await transport.close();
      await server.close();
    }
  };

  app.post("/mcp", authMiddleware, handleMcp);
  app.post("/mcp/:projectId", authMiddleware, handleMcp);
  app.get(["/mcp", "/mcp/:projectId"], authMiddleware, (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed for stateless transport." },
      id: null,
    });
  });
  app.delete(["/mcp", "/mcp/:projectId"], authMiddleware, (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed for stateless transport." },
      id: null,
    });
  });

  return app;
}

export function startControlPlaneMcpServer(): void {
  const host = process.env.HOST?.trim() || "0.0.0.0";
  const port = Number(process.env.PORT ?? "8080");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid PORT for control-plane-mcp: ${process.env.PORT ?? ""}`);
  }
  const mcpToken = process.env.MCP_TOKEN?.trim();
  if (!mcpToken) {
    throw new Error("Missing MCP_TOKEN credential for control-plane-mcp.");
  }
  const controlPlaneUrl = process.env.CONTROL_PLANE_URL?.trim();
  if (!controlPlaneUrl) {
    throw new Error("Missing CONTROL_PLANE_URL for control-plane-mcp.");
  }
  const controlPlaneToken = process.env.CONTROL_PLANE_TOKEN?.trim();
  if (!controlPlaneToken) {
    throw new Error("Missing CONTROL_PLANE_TOKEN for control-plane-mcp.");
  }
  const defaultProjectId = process.env.CONTROL_PLANE_PROJECT_ID?.trim() || undefined;

  const client = createControlPlaneRestClient({
    baseUrl: controlPlaneUrl,
    token: controlPlaneToken,
  });
  const app = createControlPlaneMcpApp({ mcpToken, client, defaultProjectId });

  const httpServer = app.listen(port, host, () => {
    console.log(
      `tali-control-plane-mcp listening on http://${host}:${port}/mcp (upstream=${controlPlaneUrl})`,
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down tali-control-plane-mcp.`);
    httpServer.close((error) => {
      if (error) {
        console.error("Failed to stop HTTP server cleanly.", error);
        process.exitCode = 1;
      }
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

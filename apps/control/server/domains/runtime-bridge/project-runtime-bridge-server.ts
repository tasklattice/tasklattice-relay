import express from "express";
import { createServer } from "node:http";
import { z } from "zod";
import { registerRuntimeBridgeHealth } from "./project-runtime-bridge-health";

const configuration = z.object({
  controlUrl: z.string().url(),
  projectId: z.string().min(1),
  projectToken: z.string().min(32),
  port: z.coerce.number().int().min(1).max(65_535),
}).parse({
  controlUrl: process.env.TALI_CONTROL_INTERNAL_URL,
  projectId: process.env.TALI_PROJECT_ID,
  projectToken: process.env.TALI_PROJECT_RUNTIME_TOKEN,
  port: process.env.PORT ?? "8080",
});

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "256kb", type: ["application/json", "application/a2a+json"] }));

function agentControlPath(coordinatorInstanceId: string, suffix = ""): string {
  return `/api/v1/runtime-bridge/coordinators/${encodeURIComponent(coordinatorInstanceId)}/agents${suffix}`;
}

function vectorDatabaseControlPath(
  coordinatorInstanceId: string,
  databaseId?: string,
): string {
  const base = `/api/v1/runtime-bridge/coordinators/${encodeURIComponent(coordinatorInstanceId)}/vector-databases`;
  return databaseId
    ? `${base}/${encodeURIComponent(databaseId)}/search`
    : base;
}

function memoryControlPath(
  coordinatorInstanceId: string,
  operation: "recall" | "retain",
): string {
  return `/api/v1/runtime-bridge/coordinators/${encodeURIComponent(coordinatorInstanceId)}/memory/${operation}`;
}

function expertAgentResourceControlPath(
  agentId: string,
  versionId: string,
  resourcePath: string,
): string {
  return `/api/v1/runtime-bridge/agents/${encodeURIComponent(agentId)}/versions/${encodeURIComponent(versionId)}/resources/${resourcePath}`;
}

async function controlRequest(
  path: string,
  coordinatorToken: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${configuration.projectToken}`);
  headers.set("x-tali-coordinator-token", coordinatorToken);
  return fetch(`${configuration.controlUrl.replace(/\/$/, "")}${path}`, {
    ...init,
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(125_000),
  });
}

async function expertAgentControlRequest(
  path: string,
  expertAgentToken: string,
  identityHeaders: {
    agentId: string;
    versionId: string;
    contentDigest: string;
  },
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${configuration.projectToken}`);
  headers.set("x-tali-expert-agent-token", expertAgentToken);
  headers.set("x-tali-expert-agent-id", identityHeaders.agentId);
  headers.set("x-tali-expert-agent-version-id", identityHeaders.versionId);
  headers.set("x-tali-expert-agent-content-digest", identityHeaders.contentDigest);
  return fetch(`${configuration.controlUrl.replace(/\/$/, "")}${path}`, {
    ...init,
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(125_000),
  });
}

class CoordinatorAuthenticationError extends Error {}
class ExpertAgentAuthenticationError extends Error {}

function coordinatorToken(request: express.Request): string {
  const authorization = request.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ") || authorization.length <= 7) {
    throw new CoordinatorAuthenticationError(
      "Project Runtime Coordinator authentication is required.",
    );
  }
  return authorization.slice("Bearer ".length);
}

function expertAgentRequestIdentity(request: express.Request): {
  token: string;
  agentId: string;
  versionId: string;
  contentDigest: string;
} {
  const authorization = request.get("authorization") ?? "";
  const agentId = request.get("x-tali-expert-agent-id") ?? "";
  const versionId = request.get("x-tali-expert-agent-version-id") ?? "";
  const contentDigest = request.get("x-tali-expert-agent-content-digest") ?? "";
  if (
    !authorization.startsWith("Bearer ")
    || authorization.length <= 7
    || !agentId
    || !versionId
    || !/^sha256:[a-f0-9]{64}$/.test(contentDigest)
  ) {
    throw new ExpertAgentAuthenticationError(
      "Expert Agent Runtime authentication is required.",
    );
  }
  return {
    token: authorization.slice("Bearer ".length),
    agentId,
    versionId,
    contentDigest,
  };
}

async function relay(response: Response, target: express.Response): Promise<void> {
  const body = await response.text();
  target.status(response.status);
  target.type(response.headers.get("content-type") ?? "application/json");
  target.send(body);
}

async function relayBinary(response: Response, target: express.Response): Promise<void> {
  const body = Buffer.from(await response.arrayBuffer());
  target.status(response.status);
  const contentType = response.headers.get("content-type");
  if (contentType) target.setHeader("content-type", contentType);
  const contentDisposition = response.headers.get("content-disposition");
  if (contentDisposition) target.setHeader("content-disposition", contentDisposition);
  const digest = response.headers.get("digest");
  if (digest) target.setHeader("digest", digest);
  target.send(body);
}

function mcpControlPath(
  coordinatorInstanceId: string,
  serverId?: string,
): string {
  const base = `/api/v1/runtime-bridge/coordinators/${encodeURIComponent(coordinatorInstanceId)}/mcp/servers`;
  return serverId ? `${base}/${encodeURIComponent(serverId)}` : base;
}

function bridgeMcpServerUrl(
  request: express.Request,
  coordinatorInstanceId: string,
  serverId: string,
): string {
  const configured = process.env.TALI_PROJECT_RUNTIME_BRIDGE_URL?.replace(/\/$/, "");
  const origin = configured ?? `${request.protocol}://${request.get("host")}`;
  return `${origin}/v1/mcp/coordinators/${encodeURIComponent(coordinatorInstanceId)}/servers/${encodeURIComponent(serverId)}`;
}

function skillsControlPath(
  coordinatorInstanceId: string,
  suffix: string,
): string {
  return `/api/v1/runtime-bridge/coordinators/${encodeURIComponent(coordinatorInstanceId)}/skills/${suffix}`;
}

function bridgeAgentUrl(
  request: express.Request,
  coordinatorInstanceId: string,
  agentId: string,
): string {
  const configured = process.env.TALI_PROJECT_RUNTIME_BRIDGE_URL?.replace(/\/$/, "");
  const origin = configured ?? `${request.protocol}://${request.get("host")}`;
  return `${origin}/v1/a2a/coordinators/${encodeURIComponent(coordinatorInstanceId)}/agents/${encodeURIComponent(agentId)}`;
}

function bridgeVectorDatabaseSearchUrl(
  request: express.Request,
  coordinatorInstanceId: string,
  databaseId: string,
): string {
  const configured = process.env.TALI_PROJECT_RUNTIME_BRIDGE_URL?.replace(/\/$/, "");
  const origin = configured ?? `${request.protocol}://${request.get("host")}`;
  const query = new URLSearchParams({ coordinatorInstanceId });
  return `${origin}/v1/hermes/vector-databases/${encodeURIComponent(databaseId)}/search?${query}`;
}

registerRuntimeBridgeHealth(app, configuration);

for (const resource of [
  { route: "mcp/call", control: "mcp/call" },
  { route: "knowledge/search", control: "knowledge/search" },
  { route: "models/complete", control: "models/complete" },
] as const) {
  app.post(
    `/v1/expert-agent-runtime/resources/${resource.route}`,
    async (request, response, next) => {
      try {
        const identity = expertAgentRequestIdentity(request);
        await relay(
          await expertAgentControlRequest(
            expertAgentResourceControlPath(
              identity.agentId,
              identity.versionId,
              resource.control,
            ),
            identity.token,
            identity,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(request.body),
            },
          ),
          response,
        );
      } catch (error) {
        next(error);
      }
    },
  );
}

app.post(
  "/v1/expert-agent-runtime/runs/events",
  async (request, response, next) => {
    try {
      const identity = expertAgentRequestIdentity(request);
      await relay(
        await expertAgentControlRequest(
          `/api/v1/runtime-bridge/agents/${encodeURIComponent(identity.agentId)}/versions/${encodeURIComponent(identity.versionId)}/runs/events`,
          identity.token,
          identity,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(request.body),
          },
        ),
        response,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Native Hindsight SDK transport over the existing authenticated Project bridge.
for (const route of [
  { method: "get", path: "version" },
  { method: "get", path: "v1/version" },
  { method: "get", path: "v1/default/banks/:bankId/config" },
  { method: "get", path: "v1/default/banks/:bankId/documents" },
  { method: "get", path: "v1/default/banks/:bankId/operations" },
  { method: "get", path: "v1/default/banks/:bankId/knowledge-base/tree" },
  { method: "get", path: "v1/default/banks/:bankId/knowledge-base/search" },
  { method: "get", path: "v1/default/banks/:bankId/knowledge-base/pages/:pageId" },
  { method: "post", path: "v1/default/banks/:bankId/knowledge-base/pages" },
  { method: "post", path: "v1/default/banks/:bankId/knowledge-base/folders" },
  { method: "patch", path: "v1/default/banks/:bankId/knowledge-base/nodes/:nodeId" },
  { method: "post", path: "v1/default/banks/:bankId/memories" },
  { method: "post", path: "v1/default/banks/:bankId/memories/recall" },
  { method: "post", path: "v1/default/banks/:bankId/reflect" },
  { method: "get", path: "v1/default/banks/:bankId/operations/:operationId" },
] as const) {
  app[route.method](
    `/v1/hindsight/coordinators/:coordinatorInstanceId/${route.path}`,
    async (request, response, next) => {
      try {
        const instanceId = z.string().regex(/^[a-zA-Z0-9_-]+$/).parse(request.params.coordinatorInstanceId);
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(request.query)) {
          if (typeof value !== "string") { response.sendStatus(400); return; }
          query.set(key, value);
        }
        let path = route.path as string;
        for (const name of ["bankId", "operationId", "pageId", "nodeId"] as const) {
          if (path.includes(`:${name}`)) {
            path = path.replace(`:${name}`, z.string().regex(/^[a-zA-Z0-9_-]+$/).parse((request.params as Record<string, string>)[name]));
          }
        }
        await relay(await controlRequest(
          `/api/v1/runtime-bridge/coordinators/${instanceId}/hindsight/${path}${query.size ? `?${query}` : ""}`,
          coordinatorToken(request),
          { method: route.method.toUpperCase(),
            headers: { "content-type": "application/json" },
            ...(["post", "patch"].includes(route.method) ? { body: JSON.stringify(request.body) } : {}),
          },
        ), response);
      } catch (error) { next(error); }
    },
  );
}

for (const operation of ["recall", "retain"] as const) {
  app.post(
    `/v1/memory/coordinators/:coordinatorInstanceId/${operation}`,
    async (request, response, next) => {
      try {
        const coordinatorInstanceId = z.string().min(1).max(160).parse(
          request.params.coordinatorInstanceId,
        );
        await relay(
          await controlRequest(
            memoryControlPath(coordinatorInstanceId, operation),
            coordinatorToken(request),
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(request.body),
            },
          ),
          response,
        );
      } catch (error) {
        next(error);
      }
    },
  );
}

app.get("/v1/agents", async (request, response, next) => {
  try {
    const coordinatorInstanceId = z.string().min(1).max(160).parse(
      request.query.coordinatorInstanceId,
    );
    await relay(
      await controlRequest(
        agentControlPath(coordinatorInstanceId),
        coordinatorToken(request),
      ),
      response,
    );
  } catch (error) {
    next(error);
  }
});

app.get("/v1/hermes/a2a-agents", async (request, response, next) => {
  try {
    const coordinatorInstanceId = z.string().min(1).max(160).parse(
      request.query.coordinatorInstanceId,
    );
    const token = coordinatorToken(request);
    const upstream = await controlRequest(agentControlPath(coordinatorInstanceId), token);
    const payload = await upstream.json() as {
      data?: Array<{
        id: string;
        skills: Array<{ id: string }>;
        timeoutSeconds: number;
      }>;
    };
    if (!upstream.ok) return void response.status(upstream.status).json(payload);
    response.json({
      a2a_agents: Object.fromEntries((payload.data ?? []).map((agent) => [
        agent.id,
        {
          url: bridgeAgentUrl(request, coordinatorInstanceId, agent.id),
          timeout: agent.timeoutSeconds,
          capabilities: agent.skills.map((skill) => skill.id),
          auth: { type: "bearer", token },
        },
      ])),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/v1/hermes/vector-databases", async (request, response, next) => {
  try {
    const coordinatorInstanceId = z.string().min(1).max(160).parse(
      request.query.coordinatorInstanceId,
    );
    const token = coordinatorToken(request);
    const upstream = await controlRequest(
      vectorDatabaseControlPath(coordinatorInstanceId),
      token,
    );
    const payload = await upstream.json() as {
      data?: Array<{
        description: string;
        id: string;
        name: string;
        topK: number;
      }>;
    };
    if (!upstream.ok) return void response.status(upstream.status).json(payload);
    response.json({
      vector_databases: Object.fromEntries((payload.data ?? []).map((database) => [
        database.id,
        {
          name: database.name,
          description: database.description,
          top_k: database.topK,
          url: bridgeVectorDatabaseSearchUrl(
            request,
            coordinatorInstanceId,
            database.id,
          ),
        },
      ])),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/v1/hermes/vector-databases/:databaseId/search", async (request, response, next) => {
  try {
    const coordinatorInstanceId = z.string().min(1).max(160).parse(
      request.query.coordinatorInstanceId,
    );
    const databaseId = z.string().min(1).max(160).parse(request.params.databaseId);
    await relay(
      await controlRequest(
        vectorDatabaseControlPath(coordinatorInstanceId, databaseId),
        coordinatorToken(request),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request.body),
        },
      ),
      response,
    );
  } catch (error) {
    next(error);
  }
});

// Per-Server Relay MCP Gateway routes (replaces LiteLLM MCP aggregation).
app.get(
  "/v1/mcp/coordinators/:coordinatorInstanceId/servers",
  async (request, response, next) => {
    try {
      const coordinatorInstanceId = z.string().regex(/^[a-zA-Z0-9_-]+$/).parse(
        request.params.coordinatorInstanceId,
      );
      const token = coordinatorToken(request);
      const upstream = await controlRequest(
        mcpControlPath(coordinatorInstanceId),
        token,
      );
      const payload = (await upstream.json()) as {
        data?: Array<{
          id: string;
          key: string;
          name: string;
          alias: string;
          description: string;
          transport: string;
          allowedToolCount: number;
        }>;
      };
      if (!upstream.ok) return void response.status(upstream.status).json(payload);
      response.json({
        data: (payload.data ?? []).map((server) => ({
          ...server,
          url: bridgeMcpServerUrl(request, coordinatorInstanceId, server.id),
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

for (const method of ["post", "get", "delete"] as const) {
  app[method](
    "/v1/mcp/coordinators/:coordinatorInstanceId/servers/:serverId",
    async (request, response, next) => {
      try {
        const coordinatorInstanceId = z.string().regex(/^[a-zA-Z0-9_-]+$/).parse(
          request.params.coordinatorInstanceId,
        );
        const serverId = z.string().min(1).max(160).parse(request.params.serverId);
        const headers: Record<string, string> = {};
        const accept = request.get("accept");
        if (accept) headers.accept = accept;
        const sessionId = request.get("mcp-session-id");
        if (sessionId) headers["mcp-session-id"] = sessionId;
        const protocolVersion = request.get("mcp-protocol-version");
        if (protocolVersion) headers["mcp-protocol-version"] = protocolVersion;
        if (method === "post") {
          headers["content-type"] = request.get("content-type") ?? "application/json";
        }
        const upstream = await controlRequest(
          mcpControlPath(coordinatorInstanceId, serverId),
          coordinatorToken(request),
          {
            method: method.toUpperCase(),
            headers,
            ...(method === "post" ? { body: JSON.stringify(request.body) } : {}),
          },
        );
        response.status(upstream.status);
        const contentType = upstream.headers.get("content-type");
        if (contentType) response.setHeader("content-type", contentType);
        const upstreamSessionId = upstream.headers.get("mcp-session-id");
        if (upstreamSessionId) response.setHeader("mcp-session-id", upstreamSessionId);
        response.setHeader("cache-control", "no-store");
        const text = await upstream.text();
        response.send(text);
      } catch (error) {
        next(error);
      }
    },
  );
}

const agentBase = "/v1/a2a/coordinators/:coordinatorInstanceId/agents/:agentId";
for (const skillIndexPath of [
  "/v1/skills/coordinators/:coordinatorInstanceId/.well-known/agent-skills/index.json",
  "/v1/skills/coordinators/:coordinatorInstanceId/index.json",
]) {
  app.get(skillIndexPath, async (request, response, next) => {
    try {
      const coordinatorInstanceId = z.string().regex(/^[a-zA-Z0-9_-]+$/).parse(
        request.params.coordinatorInstanceId,
      );
      await relay(
        await controlRequest(
          skillsControlPath(coordinatorInstanceId, ".well-known/agent-skills/index.json"),
          coordinatorToken(request),
        ),
        response,
      );
    } catch (error) {
      next(error);
    }
  });
}

app.get(
  "/v1/skills/coordinators/:coordinatorInstanceId/:skillName/versions/:version/artifact",
  async (request, response, next) => {
    try {
      const coordinatorInstanceId = z.string().regex(/^[a-zA-Z0-9_-]+$/).parse(
        request.params.coordinatorInstanceId,
      );
      const skillName = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).parse(
        request.params.skillName,
      );
      const version = z.string().min(1).max(40).parse(request.params.version);
      await relayBinary(
        await controlRequest(
          skillsControlPath(
            coordinatorInstanceId,
            `${encodeURIComponent(skillName)}/versions/${encodeURIComponent(version)}/artifact`,
          ),
          coordinatorToken(request),
        ),
        response,
      );
    } catch (error) {
      next(error);
    }
  },
);
for (const cardPath of [
  `${agentBase}/.well-known/agent-card.json`,
  `${agentBase}/.well-known/agent.json`,
]) {
  app.get(cardPath, async (request, response, next) => {
    try {
      const coordinatorInstanceId = z.string().parse(request.params.coordinatorInstanceId);
      const agentId = z.string().parse(request.params.agentId);
      const publicEndpoint = bridgeAgentUrl(
        request,
        coordinatorInstanceId,
        agentId,
      );
      await relay(
        await controlRequest(
          `${agentControlPath(coordinatorInstanceId, `/${encodeURIComponent(agentId)}`)}/agent-card`,
          coordinatorToken(request),
          { headers: { "x-tali-bridge-agent-url": publicEndpoint } },
        ),
        response,
      );
    } catch (error) {
      next(error);
    }
  });
}

app.post(agentBase, async (request, response, next) => {
  try {
    const coordinatorInstanceId = z.string().parse(request.params.coordinatorInstanceId);
    const agentId = z.string().parse(request.params.agentId);
    await relay(
      await controlRequest(
        agentControlPath(coordinatorInstanceId, `/${encodeURIComponent(agentId)}`),
        coordinatorToken(request),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "a2a-version": request.get("a2a-version") ?? "1.0",
          },
          body: JSON.stringify(request.body),
        },
      ),
      response,
    );
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  console.error(error);
  response.status(
    error instanceof CoordinatorAuthenticationError
      || error instanceof ExpertAgentAuthenticationError
      ? 401
      : error instanceof z.ZodError
        ? 400
        : 502,
  ).json({
    error: error instanceof Error ? error.message : "Runtime Bridge request failed.",
  });
});

function startupLogUrl(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    const url = new URL(value);
    // URLs can carry credentials; keep only the routing details in logs.
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return "[invalid URL]";
  }
}

createServer(app).listen(configuration.port, "0.0.0.0", () => {
  const control = new URL(configuration.controlUrl);
  console.log(JSON.stringify({
    event: "project-runtime-bridge.started",
    host: "0.0.0.0",
    port: configuration.port,
    projectId: configuration.projectId,
    controlUrl: startupLogUrl(configuration.controlUrl),
    controlHost: control.hostname,
    controlPort: Number(control.port || (control.protocol === "https:" ? 443 : 80)),
    bridgeUrl: startupLogUrl(process.env.TALI_PROJECT_RUNTIME_BRIDGE_URL),
    projectTokenConfigured: Boolean(configuration.projectToken),
  }));
});

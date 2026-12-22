import { randomUUID } from "node:crypto";
import express, { type Request, type Response } from "express";
import { z } from "zod";

const sendMessageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]),
  method: z.literal("SendMessage"),
  params: z.object({
    message: z.object({
      messageId: z.string().min(1),
      role: z.literal("ROLE_USER"),
      parts: z.array(z.object({
        text: z.string().trim().min(1).max(4_000),
      }).passthrough()).min(1).max(16),
    }).passthrough(),
  }).passthrough(),
}).passthrough();

export function createBuiltinA2aCard(id: string, baseUrl: string) {
  return {
    name: `TaskLattice Built-in A2A (${id})`,
    description: "Minimal A2A 1.0 JSON-RPC echo endpoint for transport verification.",
    version: "1.0.0",
    supportedInterfaces: [
      {
        url: baseUrl.replace(/\/$/, ""),
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [
      {
        id: "echo",
        name: "Echo",
        description: "Returns the incoming message payload for A2A transport checks.",
        tags: ["A2A", "Diagnostics"],
      },
    ],
  };
}

export async function runBuiltinA2aMessage(id: string, rawInput: unknown) {
  const input = sendMessageSchema.parse(rawInput);
  const prompt = input.params.message.parts.map((part) => part.text).join("\n").trim();
  return {
    jsonrpc: "2.0",
    id: input.id,
    result: {
      message: {
        messageId: randomUUID(),
        role: "ROLE_AGENT",
        parts: [{ text: `A2A echo (${id}): ${prompt}` }],
        metadata: { agentId: id, protocol: "A2A 1.0" },
      },
    },
  };
}

export function startA2aServer(agentId: string): void {
  const host = process.env.HOST?.trim() || "0.0.0.0";
  const port = Number(process.env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`PORT must be an integer between 1 and 65535; received ${process.env.PORT ?? ""}.`);
  }
  const configuredBaseUrl = process.env.TALI_A2A_BASE_URL?.trim().replace(/\/$/, "");
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb", type: ["application/json", "application/a2a+json"] }));
  app.get("/healthz", (_req, res) => {
    res.status(200).json({ agentId, service: "tali-builtin-agent-a2a", status: "ok" });
  });
  const serveCard = (req: Request, res: Response) => {
    const baseUrl = configuredBaseUrl || `${req.protocol}://${req.get("host")}`;
    res.status(200).json(createBuiltinA2aCard(agentId, baseUrl));
  };
  app.get("/.well-known/agent-card.json", serveCard);
  app.get("/agent-card", serveCard);
  app.post(["/", "/a2a"], async (req, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        jsonrpc: "2.0",
        id: req.body?.id ?? null,
        error: { code: -32602, message: "Invalid A2A SendMessage request." },
      });
      return;
    }
    res.status(200).json(await runBuiltinA2aMessage(agentId, parsed.data));
  });

  const httpServer = app.listen(port, host, () => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      event: "agent.a2a.server.listening",
      component: "tali-builtin-agent-a2a",
      agentId,
      host,
      port,
    }));
  });
  const shutdown = () => httpServer.close();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

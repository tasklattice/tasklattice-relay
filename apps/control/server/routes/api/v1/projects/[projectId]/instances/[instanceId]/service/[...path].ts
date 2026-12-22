import { defineControlRoute } from "#server/infra/http/control-route";
import { isServiceServingMode } from "@tali/contracts";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { runnerRequest } from "#server/domains/agent-ui/access";
import { problemResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";

const ALLOWED_SERVICE_ROUTES: Readonly<Record<string, readonly string[]>> = {
  "/health": ["GET"],
  "/.well-known/agent-card.json": ["GET"],
  "/v1/threads": ["GET"],
  "/a2a": ["POST"],
  "/v1/turns": ["POST"],
};

export default defineControlRoute(async ({ event }) => {
  const params = event.context.params ?? {};
  const { instanceId } = instanceParamsSchema.parse(params);
  const rawPath = String(params.path ?? "").replace(/^\/+/, "");
  const subpath = `/${rawPath}`;
  const method = event.req.method.toUpperCase();
  const allowedMethods = ALLOWED_SERVICE_ROUTES[subpath];
  if (!allowedMethods) {
    return problemResponse(404, "Agent service endpoint was not found.");
  }
  if (!allowedMethods.includes(method)) {
    return problemResponse(405, `Method ${method} is not allowed on ${subpath}.`);
  }

  const service = await getInstanceService(event.req);
  const instance = await service.store.get(instanceId);
  if (!instance) {
    return problemResponse(404, "Instance not found.");
  }
  if (!isServiceServingMode(instance.servingMode)) {
    return problemResponse(
      409,
      "This Instance is running in interactive mode and does not expose a service API.",
    );
  }
  if (instance.status !== "READY") {
    return problemResponse(
      503,
      `Instance is currently ${instance.status} and cannot accept service requests.`,
    );
  }

  const target = await service.runnerRuntimeTarget();
  if (!target) {
    return problemResponse(503, "Project OpenShell runtime is unavailable.");
  }

  const url = new URL(event.req.url);
  const outgoingHeaders = new Headers();
  const contentType = event.req.headers.get("content-type");
  if (contentType) outgoingHeaders.set("content-type", contentType);
  const accept = event.req.headers.get("accept");
  if (accept) outgoingHeaders.set("accept", accept);

  const body =
    method === "POST" ? await event.req.text() : undefined;

  const upstream = await runnerRequest(
    instance.sandboxName,
    target.namespace,
    `${subpath}${url.search}`,
    {
      method,
      headers: outgoingHeaders,
      ...(body !== undefined ? { body } : {}),
      signal: event.req.signal,
    },
  );

  const responseHeaders = new Headers({ "cache-control": "no-store" });
  const upstreamType = upstream.headers.get("content-type");
  if (upstreamType) responseHeaders.set("content-type", upstreamType);

  if (
    subpath === "/.well-known/agent-card.json" &&
    method === "GET" &&
    upstream.ok
  ) {
    try {
      const rawCard = (await upstream.json()) as Record<string, unknown>;
      const configuredSkills = (instance.skillIds ?? []).map((skillId) => ({
        id: skillId,
        name: skillId
          .split(/[-_]+/)
          .filter(Boolean)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(" "),
        description: `Configured ${instance.agentPlatform} skill (${skillId}) governed by TaskLattice Relay.`,
        tags: [instance.agentPlatform, instance.servingMode, skillId],
      }));
      const enrichedCard = {
        ...rawCard,
        name: instance.name,
        ...(instance.description?.trim()
          ? { description: instance.description.trim() }
          : {}),
        skills:
          configuredSkills.length > 0
            ? configuredSkills
            : Array.isArray(rawCard.skills)
              ? rawCard.skills
              : [],
      };
      responseHeaders.set("content-type", "application/json; charset=utf-8");
      return new Response(JSON.stringify(enrichedCard), {
        status: upstream.status,
        headers: responseHeaders,
      });
    } catch {
      // Fall through to raw upstream response if JSON parsing fails.
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
});

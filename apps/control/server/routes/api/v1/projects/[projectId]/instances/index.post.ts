import { defineControlRoute } from "#server/infra/http/control-route";
import { createInstanceSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";
import { ProblemError } from "#server/infra/http/problem-error";
import { personalHermesKeyPrefix } from "#server/domains/works/personal-hermes-identity";

export default defineControlRoute(async ({ event, actorId }) => {
  const input = createInstanceSchema.parse(await event.req.json());
  const idempotencyKey = event.req.headers.get("idempotency-key")?.trim();
  if (idempotencyKey?.startsWith(personalHermesKeyPrefix)) {
    throw new ProblemError(400, "reserved_idempotency_key", "Select a different Instance idempotency key.");
  }
  const service = await getInstanceService(event.req);
  const agent = await service.create(
    input,
    actorId,
    idempotencyKey || undefined,
  );
  const operation = await service.lifecycle.latestForInstance(
    agent.id,
    "provision",
  );
  if (!operation) {
    throw new Error("Instance provisioning operation was not created.");
  }
  return jsonResponse({ instanceId: agent.id, operation }, {
    status: 202,
    headers: {
      location: `/api/v1/projects/${encodeURIComponent(event.context.params?.projectId ?? "")}/instances/${agent.id}/operations/${operation.id}`,
    },
  });
});

import { defineControlRoute } from "#server/infra/http/control-route";
import { memoryExportRequestInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { signMemoryExportToken } from "#server/domains/memories/memory-export-token";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  memoryExportRequestInputSchema.parse(await event.req.json());
  const memoryId = memoryIdFromParams(event.context.params);
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
  if (!projectId) throw new Error("A Project ID is required.");
  const grant = signMemoryExportToken({ actorId, memoryId, projectId });
  const url = new URL(event.req.url);
  const downloadUrl = `${url.pathname}/${encodeURIComponent(grant.token)}`;
  const service = await getMemoryService(event.req);
  await service.consumeOperationBudget({
    action: "export",
    actorId,
    limit: 3,
    memoryId,
    windowMs: 5 * 60_000,
  });
  await service.recordExportGrant(
    memoryId,
    actorId,
    grant.expiresAt,
  );
  return jsonResponse({ downloadUrl, expiresAt: grant.expiresAt }, {
    status: 201,
    headers: { "cache-control": "no-store" },
  });
});

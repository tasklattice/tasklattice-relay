import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryResourceQuery } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";
import { admissionEvidenceForRequest, decisiveAdmissionEvidence } from "#server/authorization/authorization-context";

export default defineControlRoute(async ({ event }) => {
  const admission = decisiveAdmissionEvidence(admissionEvidenceForRequest(event.req));
  const query = memoryResourceQuery(event.req);
  return jsonResponse(await (await getMemoryService(event.req)).listResources({
    ...query,
    ...(admission?.roleId === "ROLE_USER" ? { personalMemoryUserId: admission.actorId } : {}),
  }));
});

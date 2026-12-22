import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryResourceQuery } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";
import { admissionEvidenceForRequest, decisiveAdmissionEvidence } from "#server/infra/authorization/authorization-context";

export default defineControlRoute(async ({ event }) => {
  const admission = decisiveAdmissionEvidence(admissionEvidenceForRequest(event.req));
  const query = memoryResourceQuery(event.req);
  return jsonResponse(await (await getMemoryService(event.req)).listResources({
    ...query,
    ...(admission?.roleId === "ROLE_USER" ? { personalMemoryUserId: admission.actorId } : {}),
  }));
});

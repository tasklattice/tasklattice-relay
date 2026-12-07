import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../http/responses";
import { memoryResourceQuery } from "../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../services";
import { admissionEvidenceForRequest, decisiveAdmissionEvidence } from "../../../../../../authorization/authorization-context";

export default defineHandler(async (event) => {
  try { await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const admission = decisiveAdmissionEvidence(admissionEvidenceForRequest(event.req));
    const query = memoryResourceQuery(event.req);
    return jsonResponse(await (await getMemoryService(event.req)).listResources({
      ...query,
      ...(admission?.roleId === "ROLE_USER" ? { personalMemoryUserId: admission.actorId } : {}),
    }));
  } catch (error) {
    return errorResponse(error);
  }
});

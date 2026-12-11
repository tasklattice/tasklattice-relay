import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { admissionEvidenceForRequest } from "../../../../../../authorization/authorization-context";
import { errorResponse, jsonResponse } from "../../../../../../http/responses";
import { getInstanceService } from "../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    const search = new URL(event.req.url).searchParams;
    const instanceId = search.get("instanceId")?.trim() || undefined;
    const includeSensitiveContent = search.get("include_sensitive") === "true"
      && admissionEvidenceForRequest(event.req).some((evidence) =>
        evidence.capability === "CAP_AUDIT_SENSITIVE_CONTENT_VIEW"
        && evidence.decision === "ALLOW"
      );
    const service = await getInstanceService(event.req);
    const result = await service.getProjectSandboxAudit(instanceId, { includeSensitiveContent });
    return jsonResponse(result, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
});

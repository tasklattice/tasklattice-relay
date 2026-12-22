import { defineControlRoute } from "#server/infra/http/control-route";
import { admissionEvidenceForRequest } from "#server/infra/authorization/authorization-context";
import { jsonResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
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
});

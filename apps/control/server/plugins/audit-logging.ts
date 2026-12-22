import { definePlugin } from "nitro";
import { createStructuredLogger, serializeError } from "../infra/observability/structured-logger";
import { controlRequestId } from "../infra/observability/request-diagnostics";
import {
  captureAuditRequest,
  captureDeniedAdmissionRequest,
  writeAuditResponse,
  type CapturedAuditRequest,
} from "../domains/audit-logs/audit-request";
import {
  admissionEvidenceForRequest,
  decisiveAdmissionEvidence,
} from "../infra/authorization/authorization-context";

interface AuditRequestContext extends Record<string, unknown> {
  platformAuditCapture?: CapturedAuditRequest;
}

const logger = createStructuredLogger("control");

export default definePlugin((nitro) => {
  nitro.hooks.hook("request", async (event) => {
    const context = (event.req.context ??= {}) as AuditRequestContext;
    const captured = await captureAuditRequest(event.req);
    if (captured) context.platformAuditCapture = captured;
  });
  nitro.hooks.hook("response", async (response, event) => {
    let captured = (event.req.context as AuditRequestContext | undefined)
      ?.platformAuditCapture;
    const admission = admissionEvidenceForRequest(event.req);
    if (!captured) {
      const decisive = decisiveAdmissionEvidence(admission);
      if (!decisive || decisive.decision === "ALLOW") return;
      captured = await captureDeniedAdmissionRequest(event.req, decisive);
    }
    captured.admission = admission;
    const write = writeAuditResponse(captured, response).catch((error) => {
      logger.log("error", "audit.write_failed", {
        requestId: controlRequestId(event.req), ...serializeError(error),
      });
    });
    if (event.req.waitUntil) {
      void event.req.waitUntil(write);
    } else {
      void write;
    }
  });
});

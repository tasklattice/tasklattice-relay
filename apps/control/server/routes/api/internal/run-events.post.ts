import { runTelemetryEventSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { errorResponse, jsonResponse, problemResponse } from "#server/infra/http/responses";
import { ProjectStore } from "#server/domains/projects/project-store";
import { RunService } from "#server/domains/runs/run-service";
import {
  runTelemetryBearerToken,
  verifyRunTelemetryToken,
} from "#server/domains/runs/run-telemetry-token";

export default defineHandler(async (event) => {
  let claims;
  try {
    const token = runTelemetryBearerToken(event.req);
    if (!token) throw new Error("Run telemetry authentication required.");
    claims = await verifyRunTelemetryToken(token);
  } catch (error) {
    return problemResponse(
      401,
      error instanceof Error ? error.message : "Run telemetry authentication required.",
      { code: "authentication_required" },
    );
  }
  try {
    const input = runTelemetryEventSchema.parse(await event.req.json());
    const run = await new RunService(new ProjectStore(claims.projectId)).ingest(claims, input);
    return jsonResponse(run, { status: input.event === "started" ? 202 : 200 });
  } catch (error) {
    return errorResponse(error);
  }
});

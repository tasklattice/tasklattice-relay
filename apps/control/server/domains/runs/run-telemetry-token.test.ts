import { describe, expect, it } from "vitest";
import {
  signRunTelemetryToken,
  verifyRunTelemetryToken,
} from "./run-telemetry-token";

describe("Run telemetry token", () => {
  it("round-trips only the scoped Project and Instance claims", async () => {
    const token = await signRunTelemetryToken({
      projectId: "individual",
      instanceId: "ti-abcdefghijklm",
      agentPlatform: "hermes",
    });
    await expect(verifyRunTelemetryToken(token)).resolves.toMatchObject({
      projectId: "individual",
      instanceId: "ti-abcdefghijklm",
      agentPlatform: "hermes",
    });
  });

  it("rejects a tampered scope", async () => {
    const token = await signRunTelemetryToken({
      projectId: "individual",
      instanceId: "ti-abcdefghijklm",
      agentPlatform: "hermes",
    });
    const [header, body, signature] = token.split(".");
    const claims = JSON.parse(Buffer.from(body!, "base64url").toString("utf8"));
    claims.projectId = "project-b";
    const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${signature}`;
    await expect(verifyRunTelemetryToken(tampered)).rejects.toThrow(/signature/i);
  });
});

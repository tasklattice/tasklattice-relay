export type RunnerLogLevel = "info" | "warning" | "error";

export interface RunnerLogContext {
  instanceId?: string;
  operationId?: string;
  sandboxName?: string;
  agentPlatform?: string;
  namespace?: string;
}

export function logRunnerEvent(
  level: RunnerLogLevel,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (/token|secret|apikey|api_key|password|authorization/i.test(key)) continue;
    sanitized[key] = value;
  }
  const payload = JSON.stringify({
    ...sanitized,
    timestamp: new Date().toISOString(),
    level,
    component: "openshell-runner",
    event,
  });
  if (level === "error") console.error(payload);
  else if (level === "warning") console.warn(payload);
  else console.info(payload);
}

export function serializeRunnerError(error: unknown): {
  error: string;
  errorType: string;
} {
  if (error instanceof Error) {
    return {
      error: error.message.slice(0, 2_000),
      errorType: error.name || "Error",
    };
  }
  return {
    error: String(error).slice(0, 2_000),
    errorType: typeof error,
  };
}

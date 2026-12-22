import type {
  PlatformAuditLogEvent,
  PlatformAuditLogQuery,
} from "@tali/contracts";
import { auditQuerySchema } from "../../infra/api-contracts/schemas";

function optionalParameter(parameters: URLSearchParams, name: string): string | undefined {
  const value = parameters.get(name)?.trim();
  return value ? value : undefined;
}

export function parseAuditLogQuery(request: Request): PlatformAuditLogQuery {
  const parameters = new URL(request.url).searchParams;
  const parsed = auditQuerySchema.parse({
    query: optionalParameter(parameters, "query"),
    from: optionalParameter(parameters, "from"),
    to: optionalParameter(parameters, "to"),
    actorId: optionalParameter(parameters, "actorId"),
    action: optionalParameter(parameters, "action"),
    objectType: optionalParameter(parameters, "objectType"),
    outcome: optionalParameter(parameters, "outcome"),
    cursor: optionalParameter(parameters, "cursor"),
    limit: optionalParameter(parameters, "limit"),
    direction: optionalParameter(parameters, "direction"),
    include_sensitive: optionalParameter(parameters, "include_sensitive"),
  });
  return {
    ...(parsed.query ? { query: parsed.query } : {}),
    ...(parsed.from ? { from: parsed.from } : {}),
    ...(parsed.to ? { to: parsed.to } : {}),
    ...(parsed.actorId ? { actorId: parsed.actorId } : {}),
    ...(parsed.action ? { action: parsed.action } : {}),
    ...(parsed.objectType ? { objectType: parsed.objectType } : {}),
    ...(parsed.outcome ? { outcome: parsed.outcome } : {}),
    ...(parsed.cursor ? { cursor: parsed.cursor } : {}),
    ...(parsed.limit ? { limit: parsed.limit } : {}),
    ...(parsed.direction ? { direction: parsed.direction } : {}),
  };
}

const csvColumns = [
  ["Time", (event: PlatformAuditLogEvent) => event.occurredAt],
  ["Actor", (event: PlatformAuditLogEvent) => event.actor.name],
  ["Actor email", (event: PlatformAuditLogEvent) => event.actor.email],
  ["Actor type", (event: PlatformAuditLogEvent) => event.actor.type],
  ["Authorization role", (event: PlatformAuditLogEvent) => event.authorization.role],
  ["Authorization decision", (event: PlatformAuditLogEvent) => event.authorization.decision],
  ["Required capability", (event: PlatformAuditLogEvent) => event.authorization.capability],
  ["Authorization reason", (event: PlatformAuditLogEvent) => event.authorization.reason],
  ["Action", (event: PlatformAuditLogEvent) => event.action],
  ["Verb", (event: PlatformAuditLogEvent) => event.verb],
  ["Object type", (event: PlatformAuditLogEvent) => event.object.type],
  ["Object ID", (event: PlatformAuditLogEvent) => event.object.id],
  ["Object name", (event: PlatformAuditLogEvent) => event.object.name],
  ["Outcome", (event: PlatformAuditLogEvent) => event.outcome],
  ["Summary", (event: PlatformAuditLogEvent) => event.summary],
  ["Request ID", (event: PlatformAuditLogEvent) => event.request.id],
  ["Method", (event: PlatformAuditLogEvent) => event.request.method],
  ["Route", (event: PlatformAuditLogEvent) => event.request.route],
  ["IP address", (event: PlatformAuditLogEvent) => event.request.ipAddress],
  ["Trace ID", (event: PlatformAuditLogEvent) => event.trace?.traceId],
  ["Span ID", (event: PlatformAuditLogEvent) => event.trace?.spanId],
] as const;

function escapeCsvCell(value: unknown): string {
  const stringValue = value == null ? "" : String(value);
  const spreadsheetSafe = /^[=+\-@\t\r]/.test(stringValue)
    ? `'${stringValue}`
    : stringValue;
  return `"${spreadsheetSafe.replaceAll('"', '""')}"`;
}

export function createAuditLogCsv(events: readonly PlatformAuditLogEvent[]): string {
  const header = csvColumns.map(([label]) => escapeCsvCell(label)).join(",");
  const rows = events.map((event) =>
    csvColumns.map(([, value]) => escapeCsvCell(value(event))).join(","),
  );
  return `\uFEFF${[header, ...rows].join("\r\n")}\r\n`;
}

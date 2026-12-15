import http2 from "node:http2";

/**
 * Zero-dependency HTTP/2 gRPC client for OpenShell Gateway (`openshell.v1.OpenShell`).
 *
 * Replaces CLI subprocess spawning (`openshell sandbox get/list/delete/start`,
 * `openshell provider delete`, `openshell service list/delete`, `openshell status`)
 * with direct typed HTTP/2 unary RPCs using official OpenShell 0.1.11 protobuf
 * wire definitions (`proto/openshell.proto` @ `2b03ec2d`).
 */

export const GRPC_STATUS = {
  OK: 0,
  CANCELLED: 1,
  UNKNOWN: 2,
  INVALID_ARGUMENT: 3,
  DEADLINE_EXCEEDED: 4,
  NOT_FOUND: 5,
  ALREADY_EXISTS: 6,
  PERMISSION_DENIED: 7,
  RESOURCE_EXHAUSTED: 8,
  FAILED_PRECONDITION: 9,
  ABORTED: 10,
  UNIMPLEMENTED: 12,
  INTERNAL: 13,
  UNAVAILABLE: 14,
  UNAUTHENTICATED: 16,
} as const;

export const DELETION_OUTCOME = {
  UNSPECIFIED: 0,
  COMPLETED: 1,
  ACCEPTED: 2,
  ALREADY_ABSENT: 3,
} as const;

export type DeletionOutcome =
  (typeof DELETION_OUTCOME)[keyof typeof DELETION_OUTCOME];

const SANDBOX_PHASE_NAMES: Record<number, string> = {
  0: "Unspecified",
  1: "Provisioning",
  2: "Ready",
  3: "Error",
  4: "Deleting",
  5: "Unknown",
  6: "Stopping",
  7: "Stopped",
  8: "Starting",
  9: "Completed",
  11: "Suspending",
  12: "Suspended",
};

export class OpenShellGrpcError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    readonly grpcMessage: string,
  ) {
    super(grpcMessage || `OpenShell gRPC ${method} failed with status ${code}`);
    this.name = "OpenShellGrpcError";
  }
}

export interface GrpcSandboxCondition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
}

export interface GrpcObservedSandbox {
  id?: string;
  name: string;
  phase: string;
  conditions?: GrpcSandboxCondition[];
}

export interface GrpcServiceEndpoint {
  sandbox: string;
  name: string;
  targetPort: number;
  url?: string;
  applicationUrl?: string;
  gatewayUrl?: string;
}

export interface GrpcHealthResponse {
  status: number;
  version: string;
}

export interface GrpcUnaryResult {
  status: number;
  message: string;
  payload: Buffer;
}

export type GrpcUnaryTransport = (
  endpoint: string,
  methodPath: string,
  payload: Buffer,
  timeoutMs: number,
) => Promise<GrpcUnaryResult>;

// ---------------------------------------------------------------------------
// Minimal Protobuf wire encoder / decoder (proto3 binary format)
// ---------------------------------------------------------------------------

export function encodeVarint(value: number | bigint): Buffer {
  const bytes: number[] = [];
  let v = typeof value === "bigint" ? value : BigInt(value);
  if (v < 0n) v = BigInt.asUintN(64, v);
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

export function encodeVarintField(field: number, value: number | bigint): Buffer {
  return Buffer.concat([encodeVarint((field << 3) | 0), encodeVarint(value)]);
}

export function encodeBytesField(field: number, data: Buffer): Buffer {
  return Buffer.concat([
    encodeVarint((field << 3) | 2),
    encodeVarint(data.length),
    data,
  ]);
}

export function encodeStringField(field: number, value: string): Buffer {
  return encodeBytesField(field, Buffer.from(value, "utf8"));
}

export function encodeWorkspaceSelectorField(
  field: number,
  workspace: string,
): Buffer {
  // openshell.datamodel.v1.WorkspaceSelector { string workspace = 1; }
  return encodeBytesField(field, encodeStringField(1, workspace));
}

export interface ProtoField {
  field: number;
  wireType: number;
  varint?: bigint;
  bytes?: Buffer;
}

function readVarint(buf: Buffer, offset: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++]!;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [result, pos];
    shift += 7n;
    if (shift > 63n) throw new Error("Protobuf varint overflow");
  }
  throw new Error("Truncated protobuf varint");
}

export function decodeProtoFields(buf: Buffer): ProtoField[] {
  const fields: ProtoField[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    pos = afterTag;
    const field = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    if (wireType === 0) {
      const [varint, next] = readVarint(buf, pos);
      pos = next;
      fields.push({ field, wireType, varint });
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) throw new Error("Truncated 64-bit protobuf field");
      fields.push({ field, wireType, bytes: buf.subarray(pos, pos + 8) });
      pos += 8;
    } else if (wireType === 2) {
      const [lenBig, afterLen] = readVarint(buf, pos);
      const len = Number(lenBig);
      pos = afterLen;
      if (pos + len > buf.length) throw new Error("Truncated length-delimited protobuf field");
      fields.push({ field, wireType, bytes: buf.subarray(pos, pos + len) });
      pos += len;
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) throw new Error("Truncated 32-bit protobuf field");
      fields.push({ field, wireType, bytes: buf.subarray(pos, pos + 4) });
      pos += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type ${wireType}`);
    }
  }
  return fields;
}

function firstString(fields: ProtoField[], fieldNum: number): string {
  const found = fields.find((f) => f.field === fieldNum && f.bytes);
  return found?.bytes ? found.bytes.toString("utf8") : "";
}

function firstVarint(fields: ProtoField[], fieldNum: number): number {
  const found = fields.find((f) => f.field === fieldNum && f.varint !== undefined);
  return found?.varint !== undefined ? Number(found.varint) : 0;
}

function decodeCondition(buf: Buffer): GrpcSandboxCondition {
  const fields = decodeProtoFields(buf);
  const reason = firstString(fields, 3);
  const message = firstString(fields, 4);
  return {
    type: firstString(fields, 1),
    status: firstString(fields, 2),
    ...(reason ? { reason } : {}),
    ...(message ? { message } : {}),
  };
}

export function decodeSandboxMessage(buf: Buffer): GrpcObservedSandbox {
  const fields = decodeProtoFields(buf);
  const metaBytes = fields.find((f) => f.field === 1 && f.bytes)?.bytes;
  const statusBytes = fields.find((f) => f.field === 3 && f.bytes)?.bytes;

  let id = "";
  let name = "";
  if (metaBytes) {
    const metaFields = decodeProtoFields(metaBytes);
    id = firstString(metaFields, 1);
    name = firstString(metaFields, 2);
  }

  let phase = "Unknown";
  const conditions: GrpcSandboxCondition[] = [];
  if (statusBytes) {
    const statusFields = decodeProtoFields(statusBytes);
    const phaseCode = firstVarint(statusFields, 6);
    phase = SANDBOX_PHASE_NAMES[phaseCode] ?? "Unknown";
    for (const f of statusFields) {
      if (f.field === 5 && f.bytes) {
        conditions.push(decodeCondition(f.bytes));
      }
    }
  }

  return {
    ...(id ? { id } : {}),
    name,
    phase,
    ...(conditions.length ? { conditions } : {}),
  };
}

function decodeServiceEndpointResponse(buf: Buffer): GrpcServiceEndpoint {
  const fields = decodeProtoFields(buf);
  const epBytes = fields.find((f) => f.field === 1 && f.bytes)?.bytes;
  let sandbox = "";
  let name = "";
  let targetPort = 0;
  if (epBytes) {
    const epFields = decodeProtoFields(epBytes);
    sandbox = firstString(epFields, 3);
    name = firstString(epFields, 4);
    targetPort = firstVarint(epFields, 5);
  }
  const url = firstString(fields, 2);
  const applicationUrl = firstString(fields, 3);
  const gatewayUrl = firstString(fields, 4);
  return {
    sandbox,
    name,
    targetPort,
    ...(url ? { url } : {}),
    ...(applicationUrl ? { applicationUrl } : {}),
    ...(gatewayUrl ? { gatewayUrl } : {}),
  };
}

// ---------------------------------------------------------------------------
// HTTP/2 gRPC session pool + framing
// ---------------------------------------------------------------------------

const MAX_POOLED_SESSIONS = 64;
const IDLE_SESSION_TIMEOUT_MS = 300_000;
const MAX_GRPC_RESPONSE_BYTES = 16 * 1024 * 1024;

const sessionPool = new Map<string, http2.ClientHttp2Session>();

function evictSession(origin: string, session: http2.ClientHttp2Session): void {
  if (sessionPool.get(origin) === session) {
    sessionPool.delete(origin);
  }
}

function getHttp2Session(endpoint: string): http2.ClientHttp2Session {
  const origin = new URL(endpoint).origin;
  const existing = sessionPool.get(origin);
  if (existing && !existing.closed && !existing.destroyed) {
    // Refresh LRU order on reuse.
    sessionPool.delete(origin);
    sessionPool.set(origin, existing);
    return existing;
  }
  if (sessionPool.size >= MAX_POOLED_SESSIONS) {
    const oldest = sessionPool.entries().next().value;
    if (oldest) {
      sessionPool.delete(oldest[0]);
      try {
        oldest[1].close();
      } catch {
        // Ignore close errors on evicted sessions.
      }
    }
  }
  const session = http2.connect(origin);
  // Never keep Node test runners or CLI processes alive on idle pooled sockets.
  session.unref();
  const evict = () => evictSession(origin, session);
  session.setTimeout(IDLE_SESSION_TIMEOUT_MS, () => {
    evict();
    try {
      session.close();
    } catch {
      // Ignore idle close errors.
    }
  });
  session.once("close", evict);
  session.once("error", evict);
  session.once("goaway", evict);
  sessionPool.set(origin, session);
  return session;
}

export function closeOpenShellGrpcSessions(): void {
  for (const session of sessionPool.values()) {
    try {
      session.close();
    } catch {
      // Ignore close errors during shutdown/test teardown.
    }
  }
  sessionPool.clear();
}

function frameGrpcPayload(payload: Buffer): Buffer {
  const frame = Buffer.allocUnsafe(5 + payload.length);
  frame[0] = 0; // uncompressed
  frame.writeUInt32BE(payload.length, 1);
  payload.copy(frame, 5);
  return frame;
}

function unframeGrpcPayload(raw: Buffer): Buffer {
  if (raw.length === 0) return Buffer.alloc(0);
  if (raw.length < 5) throw new Error("Truncated gRPC response frame");
  if (raw[0] !== 0) throw new Error(`Unsupported gRPC compression flag ${raw[0]}`);
  const len = raw.readUInt32BE(1);
  if (raw.length < 5 + len) throw new Error("Incomplete gRPC message body");
  return raw.subarray(5, 5 + len);
}

function decodeGrpcMessageHeader(raw: string | string[] | undefined): string {
  if (!raw) return "";
  const value = Array.isArray(raw) ? raw.join(", ") : raw;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function openRequestStream(
  endpoint: string,
  methodPath: string,
): { session: http2.ClientHttp2Session; req: http2.ClientHttp2Stream } {
  const origin = new URL(endpoint).origin;
  const headers = {
    ":method": "POST",
    ":path": methodPath,
    "content-type": "application/grpc",
    te: "trailers",
  };
  let session = getHttp2Session(endpoint);
  try {
    return { session, req: session.request(headers) };
  } catch {
    // Retry once with a fresh session if the pooled session closed concurrently.
    evictSession(origin, session);
    session = getHttp2Session(endpoint);
    return { session, req: session.request(headers) };
  }
}

const defaultHttp2UnaryTransport: GrpcUnaryTransport = (
  endpoint,
  methodPath,
  payload,
  timeoutMs,
) =>
  new Promise<GrpcUnaryResult>((resolve, reject) => {
    let session: http2.ClientHttp2Session;
    let req: http2.ClientHttp2Stream;
    try {
      ({ session, req } = openRequestStream(endpoint, methodPath));
    } catch (error) {
      reject(
        new OpenShellGrpcError(
          methodPath,
          GRPC_STATUS.UNAVAILABLE,
          error instanceof Error ? error.message : String(error),
        ),
      );
      return;
    }

    let settled = false;
    let headers: http2.IncomingHttpHeaders = {};
    let trailers: http2.IncomingHttpHeaders = {};
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const cleanup = () => {
      clearTimeout(timer);
      session.off("error", onSessionError);
      session.off("close", onSessionClose);
    };

    const fail = (code: number, message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new OpenShellGrpcError(methodPath, code, message));
    };

    const onSessionError = (error: unknown) => {
      fail(GRPC_STATUS.UNAVAILABLE, error instanceof Error ? error.message : String(error));
    };

    const onSessionClose = () => {
      fail(GRPC_STATUS.UNAVAILABLE, `OpenShell gRPC session closed during ${methodPath}`);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      try {
        req.close(http2.constants.NGHTTP2_CANCEL);
      } catch {
        // Stream may already be closed.
      }
      fail(
        GRPC_STATUS.DEADLINE_EXCEEDED,
        `OpenShell gRPC ${methodPath} timed out after ${timeoutMs}ms`,
      );
    }, timeoutMs);
    timer.unref();

    session.on("error", onSessionError);
    session.on("close", onSessionClose);

    req.on("response", (incoming) => {
      headers = incoming;
    });
    req.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_GRPC_RESPONSE_BYTES) {
        try {
          req.close(http2.constants.NGHTTP2_CANCEL);
        } catch {
          // Ignore close errors.
        }
        fail(
          GRPC_STATUS.RESOURCE_EXHAUSTED,
          `OpenShell gRPC ${methodPath} response exceeded ${MAX_GRPC_RESPONSE_BYTES} bytes`,
        );
        return;
      }
      chunks.push(chunk);
    });
    req.on("trailers", (incoming) => {
      trailers = incoming;
    });
    req.on("error", (error) => {
      fail(GRPC_STATUS.UNAVAILABLE, error instanceof Error ? error.message : String(error));
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      cleanup();
      const rawStatus = trailers["grpc-status"] ?? headers["grpc-status"];
      const status = rawStatus !== undefined ? Number(rawStatus) : GRPC_STATUS.UNKNOWN;
      const message = decodeGrpcMessageHeader(
        trailers["grpc-message"] ?? headers["grpc-message"],
      );
      try {
        const body = unframeGrpcPayload(Buffer.concat(chunks));
        resolve({ status, message, payload: body });
      } catch (error) {
        reject(
          new OpenShellGrpcError(
            methodPath,
            GRPC_STATUS.INTERNAL,
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
    });

    req.write(frameGrpcPayload(payload));
    req.end();
  });

let activeTransport: GrpcUnaryTransport = defaultHttp2UnaryTransport;

export function setOpenShellGrpcTransportForTests(
  transport?: GrpcUnaryTransport,
): void {
  activeTransport = transport ?? defaultHttp2UnaryTransport;
}

const DEFAULT_RPC_TIMEOUT_MS = 15_000;

async function unaryRpc(
  endpoint: string,
  method: string,
  requestPayload: Buffer,
  timeoutMs = DEFAULT_RPC_TIMEOUT_MS,
): Promise<Buffer> {
  const path = `/openshell.v1.OpenShell/${method}`;
  const result = await activeTransport(endpoint, path, requestPayload, timeoutMs);
  if (result.status !== GRPC_STATUS.OK) {
    throw new OpenShellGrpcError(method, result.status, result.message);
  }
  return result.payload;
}

// ---------------------------------------------------------------------------
// Public typed OpenShell Gateway RPC methods
// ---------------------------------------------------------------------------

export async function grpcHealth(
  endpoint: string,
  timeoutMs = 5_000,
): Promise<GrpcHealthResponse> {
  const payload = await unaryRpc(endpoint, "Health", Buffer.alloc(0), timeoutMs);
  const fields = decodeProtoFields(payload);
  return {
    status: firstVarint(fields, 1),
    version: firstString(fields, 2),
  };
}

export async function grpcGetSandbox(
  endpoint: string,
  workspace: string,
  name: string,
): Promise<GrpcObservedSandbox | undefined> {
  // GetSandboxRequest { string name = 1; WorkspaceSelector workspace_scope = 2; }
  const req = Buffer.concat([
    encodeStringField(1, name),
    encodeWorkspaceSelectorField(2, workspace),
  ]);
  try {
    const payload = await unaryRpc(endpoint, "GetSandbox", req);
    const fields = decodeProtoFields(payload);
    const sandboxBytes = fields.find((f) => f.field === 1 && f.bytes)?.bytes;
    if (!sandboxBytes) {
      throw new Error("OpenShell returned an empty GetSandbox response.");
    }
    const sandbox = decodeSandboxMessage(sandboxBytes);
    if (sandbox.name !== name || !sandbox.phase) {
      throw new Error("OpenShell returned an invalid sandbox status.");
    }
    return sandbox;
  } catch (error) {
    if (error instanceof OpenShellGrpcError && error.code === GRPC_STATUS.NOT_FOUND) {
      return undefined;
    }
    throw error;
  }
}

export async function grpcListSandboxes(
  endpoint: string,
  workspace: string,
): Promise<GrpcObservedSandbox[]> {
  const all: GrpcObservedSandbox[] = [];
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    // ListSandboxesRequest { int32 page_size = 1; string page_token = 2; WorkspaceSelector workspace_scope = 4; }
    const parts = [
      encodeVarintField(1, 200),
      encodeWorkspaceSelectorField(4, workspace),
    ];
    if (pageToken) parts.push(encodeStringField(2, pageToken));
    let payload: Buffer;
    try {
      payload = await unaryRpc(endpoint, "ListSandboxes", Buffer.concat(parts));
    } catch (error) {
      if (error instanceof OpenShellGrpcError && error.code === GRPC_STATUS.NOT_FOUND) {
        return [];
      }
      throw error;
    }
    const fields = decodeProtoFields(payload);
    for (const f of fields) {
      if (f.field === 1 && f.bytes) {
        all.push(decodeSandboxMessage(f.bytes));
      }
    }
    pageToken = firstString(fields, 2);
    if (!pageToken) break;
  }
  return all;
}

export async function grpcDeleteSandbox(
  endpoint: string,
  workspace: string,
  name: string,
  allowMissing = true,
): Promise<DeletionOutcome> {
  // DeleteSandboxRequest { string name = 1; WorkspaceSelector workspace_scope = 2; bool allow_missing = 3; }
  const req = Buffer.concat([
    encodeStringField(1, name),
    encodeWorkspaceSelectorField(2, workspace),
    ...(allowMissing ? [encodeVarintField(3, 1)] : []),
  ]);
  try {
    const payload = await unaryRpc(endpoint, "DeleteSandbox", req, 30_000);
    const fields = decodeProtoFields(payload);
    return (firstVarint(fields, 2) || DELETION_OUTCOME.COMPLETED) as DeletionOutcome;
  } catch (error) {
    if (
      allowMissing
      && error instanceof OpenShellGrpcError
      && error.code === GRPC_STATUS.NOT_FOUND
    ) {
      return DELETION_OUTCOME.ALREADY_ABSENT;
    }
    throw error;
  }
}

export async function grpcStartSandbox(
  endpoint: string,
  workspace: string,
  name: string,
): Promise<void> {
  // StartSandboxRequest { string name = 1; WorkspaceSelector workspace_scope = 2; }
  const req = Buffer.concat([
    encodeStringField(1, name),
    encodeWorkspaceSelectorField(2, workspace),
  ]);
  await unaryRpc(endpoint, "StartSandbox", req, 60_000);
}

export async function grpcDeleteProvider(
  endpoint: string,
  workspace: string,
  name: string,
  allowMissing = true,
): Promise<DeletionOutcome> {
  // DeleteProviderRequest { string name = 1; WorkspaceSelector workspace_scope = 3; bool allow_missing = 4; }
  const req = Buffer.concat([
    encodeStringField(1, name),
    encodeWorkspaceSelectorField(3, workspace),
    ...(allowMissing ? [encodeVarintField(4, 1)] : []),
  ]);
  try {
    const payload = await unaryRpc(endpoint, "DeleteProvider", req);
    const fields = decodeProtoFields(payload);
    return (firstVarint(fields, 2) || DELETION_OUTCOME.COMPLETED) as DeletionOutcome;
  } catch (error) {
    if (
      allowMissing
      && error instanceof OpenShellGrpcError
      && error.code === GRPC_STATUS.NOT_FOUND
    ) {
      return DELETION_OUTCOME.ALREADY_ABSENT;
    }
    throw error;
  }
}

export async function grpcListServices(
  endpoint: string,
  workspace: string,
  sandbox?: string,
): Promise<GrpcServiceEndpoint[]> {
  // ListServicesRequest { string sandbox = 1; int32 page_size = 2; WorkspaceSelector workspace_scope = 4; }
  const parts = [
    encodeVarintField(2, 200),
    encodeWorkspaceSelectorField(4, workspace),
  ];
  if (sandbox) parts.push(encodeStringField(1, sandbox));
  try {
    const payload = await unaryRpc(endpoint, "ListServices", Buffer.concat(parts));
    const fields = decodeProtoFields(payload);
    const endpoints: GrpcServiceEndpoint[] = [];
    for (const f of fields) {
      if (f.field === 1 && f.bytes) {
        endpoints.push(decodeServiceEndpointResponse(f.bytes));
      }
    }
    return endpoints;
  } catch (error) {
    if (error instanceof OpenShellGrpcError && error.code === GRPC_STATUS.NOT_FOUND) {
      return [];
    }
    throw error;
  }
}

export async function grpcDeleteService(
  endpoint: string,
  workspace: string,
  sandbox: string,
  name: string,
  allowMissing = true,
): Promise<DeletionOutcome> {
  // DeleteServiceRequest { string sandbox = 1; string name = 2; WorkspaceSelector workspace_scope = 3; bool allow_missing = 4; }
  const parts = [
    encodeStringField(1, sandbox),
    ...(name ? [encodeStringField(2, name)] : []),
    encodeWorkspaceSelectorField(3, workspace),
    ...(allowMissing ? [encodeVarintField(4, 1)] : []),
  ];
  try {
    const payload = await unaryRpc(endpoint, "DeleteService", Buffer.concat(parts));
    const fields = decodeProtoFields(payload);
    return (firstVarint(fields, 2) || DELETION_OUTCOME.COMPLETED) as DeletionOutcome;
  } catch (error) {
    if (
      allowMissing
      && error instanceof OpenShellGrpcError
      && error.code === GRPC_STATUS.NOT_FOUND
    ) {
      return DELETION_OUTCOME.ALREADY_ABSENT;
    }
    throw error;
  }
}

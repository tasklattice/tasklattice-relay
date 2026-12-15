import http2 from "node:http2";
import { LRUCache } from "lru-cache";
import protobuf from "protobufjs";

/**
 * Typed HTTP/2 gRPC client for OpenShell Gateway (`openshell.v1.OpenShell`).
 *
 * Uses `protobufjs` for proto3 binary serialization against OpenShell 0.1.11
 * message definitions (`proto/openshell.proto` @ `2b03ec2d`) and `lru-cache`
 * for bounded HTTP/2 session pooling.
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
// Declarative OpenShell 0.1.11 protobuf schema (via protobufjs)
// ---------------------------------------------------------------------------

const protoRoot = protobuf.Root.fromJSON({
  nested: {
    WorkspaceSelector: {
      fields: { workspace: { type: "string", id: 1 } },
    },
    HealthResponse: {
      fields: {
        status: { type: "int32", id: 1 },
        version: { type: "string", id: 2 },
      },
    },
    SandboxMetadata: {
      fields: {
        id: { type: "string", id: 1 },
        name: { type: "string", id: 2 },
      },
    },
    SandboxCondition: {
      fields: {
        type: { type: "string", id: 1 },
        status: { type: "string", id: 2 },
        reason: { type: "string", id: 3 },
        message: { type: "string", id: 4 },
      },
    },
    SandboxStatus: {
      fields: {
        conditions: { rule: "repeated", type: "SandboxCondition", id: 5 },
        phase: { type: "int32", id: 6 },
      },
    },
    Sandbox: {
      fields: {
        metadata: { type: "SandboxMetadata", id: 1 },
        status: { type: "SandboxStatus", id: 3 },
      },
    },
    GetSandboxRequest: {
      fields: {
        name: { type: "string", id: 1 },
        workspaceScope: { type: "WorkspaceSelector", id: 2 },
      },
    },
    GetSandboxResponse: {
      fields: { sandbox: { type: "Sandbox", id: 1 } },
    },
    ListSandboxesRequest: {
      fields: {
        pageSize: { type: "int32", id: 1 },
        pageToken: { type: "string", id: 2 },
        workspaceScope: { type: "WorkspaceSelector", id: 4 },
      },
    },
    ListSandboxesResponse: {
      fields: {
        sandboxes: { rule: "repeated", type: "Sandbox", id: 1 },
        nextPageToken: { type: "string", id: 2 },
      },
    },
    DeleteSandboxRequest: {
      fields: {
        name: { type: "string", id: 1 },
        workspaceScope: { type: "WorkspaceSelector", id: 2 },
        allowMissing: { type: "bool", id: 3 },
      },
    },
    DeleteResponse: {
      fields: { outcome: { type: "int32", id: 2 } },
    },
    StartSandboxRequest: {
      fields: {
        name: { type: "string", id: 1 },
        workspaceScope: { type: "WorkspaceSelector", id: 2 },
      },
    },
    DeleteProviderRequest: {
      fields: {
        name: { type: "string", id: 1 },
        workspaceScope: { type: "WorkspaceSelector", id: 3 },
        allowMissing: { type: "bool", id: 4 },
      },
    },
    ServiceEndpoint: {
      fields: {
        sandbox: { type: "string", id: 3 },
        name: { type: "string", id: 4 },
        targetPort: { type: "int32", id: 5 },
      },
    },
    ServiceEndpointResponse: {
      fields: {
        endpoint: { type: "ServiceEndpoint", id: 1 },
        url: { type: "string", id: 2 },
        applicationUrl: { type: "string", id: 3 },
        gatewayUrl: { type: "string", id: 4 },
      },
    },
    ListServicesRequest: {
      fields: {
        sandbox: { type: "string", id: 1 },
        pageSize: { type: "int32", id: 2 },
        workspaceScope: { type: "WorkspaceSelector", id: 4 },
      },
    },
    ListServicesResponse: {
      fields: {
        endpoints: { rule: "repeated", type: "ServiceEndpointResponse", id: 1 },
      },
    },
    DeleteServiceRequest: {
      fields: {
        sandbox: { type: "string", id: 1 },
        name: { type: "string", id: 2 },
        workspaceScope: { type: "WorkspaceSelector", id: 3 },
        allowMissing: { type: "bool", id: 4 },
      },
    },
  },
});

export const openShellProto = {
  HealthResponse: protoRoot.lookupType("HealthResponse"),
  Sandbox: protoRoot.lookupType("Sandbox"),
  GetSandboxRequest: protoRoot.lookupType("GetSandboxRequest"),
  GetSandboxResponse: protoRoot.lookupType("GetSandboxResponse"),
  ListSandboxesRequest: protoRoot.lookupType("ListSandboxesRequest"),
  ListSandboxesResponse: protoRoot.lookupType("ListSandboxesResponse"),
  DeleteSandboxRequest: protoRoot.lookupType("DeleteSandboxRequest"),
  DeleteResponse: protoRoot.lookupType("DeleteResponse"),
  StartSandboxRequest: protoRoot.lookupType("StartSandboxRequest"),
  DeleteProviderRequest: protoRoot.lookupType("DeleteProviderRequest"),
  ListServicesRequest: protoRoot.lookupType("ListServicesRequest"),
  ListServicesResponse: protoRoot.lookupType("ListServicesResponse"),
  DeleteServiceRequest: protoRoot.lookupType("DeleteServiceRequest"),
} as const;

function encodeMessage(type: protobuf.Type, payload: Record<string, unknown>): Buffer {
  return Buffer.from(type.encode(payload).finish());
}

interface RawSandboxMessage {
  metadata?: { id?: string; name?: string };
  status?: {
    phase?: number;
    conditions?: Array<{
      type?: string;
      status?: string;
      reason?: string;
      message?: string;
    }>;
  };
}

interface RawServiceEndpointResponse {
  endpoint?: { sandbox?: string; name?: string; targetPort?: number };
  url?: string;
  applicationUrl?: string;
  gatewayUrl?: string;
}

function mapSandbox(raw: RawSandboxMessage): GrpcObservedSandbox {
  const id = raw.metadata?.id ?? "";
  const name = raw.metadata?.name ?? "";
  const phase = raw.status
    ? (SANDBOX_PHASE_NAMES[raw.status.phase ?? 0] ?? "Unknown")
    : "Unknown";
  const conditions: GrpcSandboxCondition[] = (raw.status?.conditions ?? []).map((c) => ({
    type: c.type ?? "",
    status: c.status ?? "",
    ...(c.reason ? { reason: c.reason } : {}),
    ...(c.message ? { message: c.message } : {}),
  }));
  return {
    ...(id ? { id } : {}),
    name,
    phase,
    ...(conditions.length ? { conditions } : {}),
  };
}

function mapServiceEndpoint(raw: RawServiceEndpointResponse): GrpcServiceEndpoint {
  return {
    sandbox: raw.endpoint?.sandbox ?? "",
    name: raw.endpoint?.name ?? "",
    targetPort: raw.endpoint?.targetPort ?? 0,
    ...(raw.url ? { url: raw.url } : {}),
    ...(raw.applicationUrl ? { applicationUrl: raw.applicationUrl } : {}),
    ...(raw.gatewayUrl ? { gatewayUrl: raw.gatewayUrl } : {}),
  };
}

// ---------------------------------------------------------------------------
// HTTP/2 gRPC session pool (lru-cache) + framing
// ---------------------------------------------------------------------------

const MAX_POOLED_SESSIONS = 64;
const IDLE_SESSION_TIMEOUT_MS = 300_000;
const MAX_GRPC_RESPONSE_BYTES = 16 * 1024 * 1024;

const sessionPool = new LRUCache<string, http2.ClientHttp2Session>({
  max: MAX_POOLED_SESSIONS,
  ttl: IDLE_SESSION_TIMEOUT_MS,
  updateAgeOnGet: true,
  dispose: (session) => {
    try {
      if (!session.closed && !session.destroyed) {
        session.close();
      }
    } catch {
      // Ignore close errors on evicted/expired sessions.
    }
  },
});

function evictSession(origin: string, session: http2.ClientHttp2Session): void {
  if (sessionPool.peek(origin) === session) {
    sessionPool.delete(origin);
  }
}

function getHttp2Session(endpoint: string): http2.ClientHttp2Session {
  const origin = new URL(endpoint).origin;
  const existing = sessionPool.get(origin);
  if (existing && !existing.closed && !existing.destroyed) {
    return existing;
  }
  const session = http2.connect(origin);
  // Never keep Node test runners or CLI processes alive on idle pooled sockets.
  session.unref();
  const evict = () => evictSession(origin, session);
  session.setTimeout(IDLE_SESSION_TIMEOUT_MS, evict);
  session.once("close", evict);
  session.once("error", evict);
  session.once("goaway", evict);
  sessionPool.set(origin, session);
  return session;
}

export function closeOpenShellGrpcSessions(): void {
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
  const decoded = openShellProto.HealthResponse.decode(payload) as unknown as {
    status?: number;
    version?: string;
  };
  return {
    status: decoded.status ?? 0,
    version: decoded.version ?? "",
  };
}

export async function grpcGetSandbox(
  endpoint: string,
  workspace: string,
  name: string,
): Promise<GrpcObservedSandbox | undefined> {
  const req = encodeMessage(openShellProto.GetSandboxRequest, {
    name,
    workspaceScope: { workspace },
  });
  try {
    const payload = await unaryRpc(endpoint, "GetSandbox", req);
    const decoded = openShellProto.GetSandboxResponse.decode(payload) as unknown as {
      sandbox?: RawSandboxMessage;
    };
    if (!decoded.sandbox) {
      throw new Error("OpenShell returned an empty GetSandbox response.");
    }
    const sandbox = mapSandbox(decoded.sandbox);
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
    const req = encodeMessage(openShellProto.ListSandboxesRequest, {
      pageSize: 200,
      ...(pageToken ? { pageToken } : {}),
      workspaceScope: { workspace },
    });
    let payload: Buffer;
    try {
      payload = await unaryRpc(endpoint, "ListSandboxes", req);
    } catch (error) {
      if (error instanceof OpenShellGrpcError && error.code === GRPC_STATUS.NOT_FOUND) {
        return [];
      }
      throw error;
    }
    const decoded = openShellProto.ListSandboxesResponse.decode(payload) as unknown as {
      sandboxes?: RawSandboxMessage[];
      nextPageToken?: string;
    };
    for (const raw of decoded.sandboxes ?? []) {
      all.push(mapSandbox(raw));
    }
    pageToken = decoded.nextPageToken ?? "";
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
  const req = encodeMessage(openShellProto.DeleteSandboxRequest, {
    name,
    workspaceScope: { workspace },
    allowMissing,
  });
  try {
    const payload = await unaryRpc(endpoint, "DeleteSandbox", req, 30_000);
    const decoded = openShellProto.DeleteResponse.decode(payload) as unknown as {
      outcome?: number;
    };
    return (decoded.outcome || DELETION_OUTCOME.COMPLETED) as DeletionOutcome;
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
  const req = encodeMessage(openShellProto.StartSandboxRequest, {
    name,
    workspaceScope: { workspace },
  });
  await unaryRpc(endpoint, "StartSandbox", req, 60_000);
}

export async function grpcDeleteProvider(
  endpoint: string,
  workspace: string,
  name: string,
  allowMissing = true,
): Promise<DeletionOutcome> {
  const req = encodeMessage(openShellProto.DeleteProviderRequest, {
    name,
    workspaceScope: { workspace },
    allowMissing,
  });
  try {
    const payload = await unaryRpc(endpoint, "DeleteProvider", req);
    const decoded = openShellProto.DeleteResponse.decode(payload) as unknown as {
      outcome?: number;
    };
    return (decoded.outcome || DELETION_OUTCOME.COMPLETED) as DeletionOutcome;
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
  const req = encodeMessage(openShellProto.ListServicesRequest, {
    ...(sandbox ? { sandbox } : {}),
    pageSize: 200,
    workspaceScope: { workspace },
  });
  try {
    const payload = await unaryRpc(endpoint, "ListServices", req);
    const decoded = openShellProto.ListServicesResponse.decode(payload) as unknown as {
      endpoints?: RawServiceEndpointResponse[];
    };
    return (decoded.endpoints ?? []).map(mapServiceEndpoint);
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
  const req = encodeMessage(openShellProto.DeleteServiceRequest, {
    sandbox,
    ...(name ? { name } : {}),
    workspaceScope: { workspace },
    allowMissing,
  });
  try {
    const payload = await unaryRpc(endpoint, "DeleteService", req);
    const decoded = openShellProto.DeleteResponse.decode(payload) as unknown as {
      outcome?: number;
    };
    return (decoded.outcome || DELETION_OUTCOME.COMPLETED) as DeletionOutcome;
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

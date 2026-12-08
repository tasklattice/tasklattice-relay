import { resolveOpenShellTarget, streamOpenShellSandboxCommand, type RunnerRuntimeTarget } from "@tali/runner";
import { ProblemError } from "../http/problem-error";
import { createStructuredLogger } from "../observability/structured-logger";

const logger = createStructuredLogger("personal-hermes");

// Run against the native loopback API inside the existing Profile. The API
// token stays in the Sandbox. Request data crosses stdin, never shell arguments.
const requestScript = String.raw`
import http.client
import json
import sys
from pathlib import Path

request = json.load(sys.stdin.buffer)
profile_home = Path("/sandbox/artifacts/.fabric/state/nvidia.fabric.hermes/main")
token = (profile_home / "interfaces" / "api.token").read_text().strip()
profile_name = request.get("profileName")
profile_synced = None
if profile_name:
    try:
        from hermes_cli.profiles import read_profile_meta, write_profile_meta
        if read_profile_meta(profile_home)["display_name"] != profile_name:
            write_profile_meta(profile_home, display_name=profile_name)
        profile_synced = True
    except (ImportError, OSError, ValueError):
        profile_synced = False
body = json.dumps(request["body"]).encode() if "body" in request else None
connection = http.client.HTTPConnection("127.0.0.1", 8642, timeout=60)
try:
    connection.request(request["method"], request["path"], body, {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
    })
    response = connection.getresponse()
    out = sys.stdout.buffer
    out.write(json.dumps([response.status, response.getheader("content-type", ""), profile_synced]).encode() + b"\n")
    out.flush()
    while chunk := response.read1(16384):
        out.write(chunk)
        out.flush()
finally:
    connection.close()
`;

// Run against the native Hermes Dashboard loopback server (port 18790) using
// interfaces/tui.token inside the Sandbox. Supports JSON, binary download,
// multipart upload, and batched GET reads in a single sandbox round-trip.
const dashboardScript = String.raw`
import base64
import http.client
import json
import sys
import uuid
from pathlib import Path

request = json.load(sys.stdin.buffer)
profile_home = Path("/sandbox/artifacts/.fabric/state/nvidia.fabric.hermes/main")
token = (profile_home / "interfaces" / "tui.token").read_text().strip()

def _do_one(conn, method, path, body=None, upload=None):
    headers = {"Authorization": "Bearer " + token}
    payload = None
    if upload is not None:
        boundary = "----TaliHermesBoundary" + uuid.uuid4().hex
        filename = str(upload.get("filename") or "upload.bin").replace('"', "_")
        mime = str(upload.get("contentType") or "application/octet-stream")
        raw = base64.b64decode(upload["dataBase64"])
        parts = [
            f"--{boundary}\r\n".encode(),
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'.encode(),
            f"Content-Type: {mime}\r\n\r\n".encode(),
            raw,
            f"\r\n--{boundary}--\r\n".encode(),
        ]
        payload = b"".join(parts)
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
        headers["Content-Length"] = str(len(payload))
    elif body is not None:
        payload = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
        headers["Content-Length"] = str(len(payload))
    conn.request(method, path, payload, headers)
    return conn.getresponse()

out = sys.stdout.buffer
if "batch" in request:
    results = {}
    conn = http.client.HTTPConnection("127.0.0.1", 18790, timeout=15)
    try:
        for item in request["batch"]:
            key = item["key"]
            try:
                resp = _do_one(conn, "GET", item["path"])
                raw = resp.read()
                if 200 <= resp.status < 300:
                    results[key] = {"ok": True, "status": resp.status, "data": json.loads(raw.decode("utf-8"))}
                else:
                    results[key] = {"ok": False, "status": resp.status, "data": None}
            except Exception:
                results[key] = {"ok": False, "status": 502, "data": None}
                conn.close()
                conn = http.client.HTTPConnection("127.0.0.1", 18790, timeout=15)
    finally:
        conn.close()
    out.write(json.dumps([200, "application/json", None]).encode() + b"\n")
    out.write(json.dumps(results).encode("utf-8"))
    out.flush()
else:
    conn = http.client.HTTPConnection("127.0.0.1", 18790, timeout=30)
    try:
        resp = _do_one(conn, request["method"], request["path"], request.get("body"), request.get("upload"))
        ctype = resp.getheader("content-type", "application/octet-stream")
        disp = resp.getheader("content-disposition")
        out.write(json.dumps([resp.status, ctype, disp]).encode() + b"\n")
        out.flush()
        while chunk := resp.read1(16384):
            out.write(chunk)
            out.flush()
    finally:
        conn.close()
`;

export function hermesChatUnavailable() {
  return new ProblemError(503, "hermes_chat_unavailable", "Hermes Chat is temporarily unavailable.");
}

async function execSandboxHttp(
  sandboxName: string,
  target: RunnerRuntimeTarget | undefined,
  signal: AbortSignal,
  script: string,
  stdinPayload: object,
  options: { allowAnyContentType?: boolean } = {},
): Promise<Response> {
  const runtimeTarget = resolveOpenShellTarget(target);
  signal.throwIfAborted();
  const child = streamOpenShellSandboxCommand(sandboxName, [
    "/opt/fabric/bin/python", "-I", "-c", script,
  ], runtimeTarget);
  const stop = () => { child.kill(); };
  signal.addEventListener("abort", stop, { once: true });
  child.once("close", () => signal.removeEventListener("abort", stop));
  child.once("error", () => child.stdout.destroy(hermesChatUnavailable()));
  child.stdin.on("error", stop);
  child.stdin.end(JSON.stringify(stdinPayload));

  const chunks = child.stdout[Symbol.asyncIterator]();
  try {
    let prefix = Buffer.alloc(0);
    let status: number;
    let contentType: string;
    let extraMeta: unknown;
    let remainder: Buffer;
    while (true) {
      const chunk = await chunks.next();
      if (chunk.done) throw hermesChatUnavailable();
      prefix = Buffer.concat([prefix, chunk.value]);
      const newline = prefix.indexOf(10);
      if (newline > 2048 || (newline === -1 && prefix.length > 2048)) throw hermesChatUnavailable();
      if (newline === -1) continue;
      const [upstreamStatus, upstreamContentType, meta] = JSON.parse(prefix.subarray(0, newline).toString("utf8"));
      status = upstreamStatus;
      contentType = upstreamContentType;
      extraMeta = meta;
      if (extraMeta === false) logger.log("warning", "personal_hermes.profile_name_sync_failed", { sandboxName });
      if (!Number.isInteger(status) || status < 200 || status > 599 || typeof contentType !== "string") {
        throw hermesChatUnavailable();
      }
      remainder = prefix.subarray(newline + 1);
      break;
    }
    if (
      !options.allowAnyContentType
      && !["application/json", "text/event-stream"].some((type) => contentType.startsWith(type))
    ) {
      throw hermesChatUnavailable();
    }
    const headers: Record<string, string> = { "content-type": contentType };
    if (typeof extraMeta === "string" && extraMeta) {
      headers["content-disposition"] = extraMeta;
    }
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        if (remainder.length) controller.enqueue(remainder);
      },
      async pull(controller) {
        const chunk = await chunks.next();
        if (chunk.done) controller.close();
        else controller.enqueue(chunk.value);
      },
      async cancel() {
        stop();
        await chunks.return?.();
      },
    }), { status, headers });
  } catch {
    stop();
    await chunks.return?.().catch(() => undefined);
    throw hermesChatUnavailable();
  }
}

export function personalHermesRuntime(sandboxName: string, target: RunnerRuntimeTarget | undefined, signal: AbortSignal) {
  return async (path: string, { body, profileName }: { body?: object; profileName?: string | undefined } = {}): Promise<Response> =>
    execSandboxHttp(sandboxName, target, signal, requestScript, {
      method: body === undefined ? "GET" : "POST",
      path,
      body,
      profileName,
    });
}

export interface DashboardRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: object;
  upload?: {
    filename: string;
    contentType: string;
    dataBase64: string;
  };
  allowAnyContentType?: boolean;
}

export function personalHermesDashboardRuntime(
  sandboxName: string,
  target: RunnerRuntimeTarget | undefined,
  signal: AbortSignal,
) {
  return {
    request: (path: string, options: DashboardRequestOptions = {}) =>
      execSandboxHttp(
        sandboxName,
        target,
        signal,
        dashboardScript,
        {
          method: options.method ?? (options.body !== undefined || options.upload !== undefined ? "POST" : "GET"),
          path,
          ...(options.body !== undefined ? { body: options.body } : {}),
          ...(options.upload !== undefined ? { upload: options.upload } : {}),
        },
        { allowAnyContentType: Boolean(options.allowAnyContentType) },
      ),
    batch: async (items: Array<{ key: string; path: string }>): Promise<Record<string, { ok: boolean; status: number; data: unknown }>> => {
      const response = await execSandboxHttp(sandboxName, target, signal, dashboardScript, { batch: items });
      return (await response.json()) as Record<string, { ok: boolean; status: number; data: unknown }>;
    },
  };
}

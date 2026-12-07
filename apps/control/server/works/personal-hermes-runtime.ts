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

export function hermesChatUnavailable() {
  return new ProblemError(503, "hermes_chat_unavailable", "Hermes Chat is temporarily unavailable.");
}

export function personalHermesRuntime(sandboxName: string, target: RunnerRuntimeTarget | undefined, signal: AbortSignal) {
  const runtimeTarget = resolveOpenShellTarget(target);
  return async (path: string, { body, profileName }: { body?: object; profileName?: string | undefined } = {}): Promise<Response> => {
    signal.throwIfAborted();
    const child = streamOpenShellSandboxCommand(sandboxName, [
      "/opt/fabric/bin/python", "-I", "-c", requestScript,
    ], runtimeTarget);
    const stop = () => { child.kill(); };
    signal.addEventListener("abort", stop, { once: true });
    child.once("close", () => signal.removeEventListener("abort", stop));
    child.once("error", () => child.stdout.destroy(hermesChatUnavailable()));
    child.stdin.on("error", stop);
    child.stdin.end(JSON.stringify({ method: body === undefined ? "GET" : "POST", path, body, profileName }));

    const chunks = child.stdout[Symbol.asyncIterator]();
    try {
      let prefix = Buffer.alloc(0);
      let status: number;
      let contentType: string;
      let remainder: Buffer;
      while (true) {
        const chunk = await chunks.next();
        if (chunk.done) throw hermesChatUnavailable();
        prefix = Buffer.concat([prefix, chunk.value]);
        const newline = prefix.indexOf(10);
        if (newline > 1024 || (newline === -1 && prefix.length > 1024)) throw hermesChatUnavailable();
        if (newline === -1) continue;
        const [upstreamStatus, upstreamContentType, profileSynced] = JSON.parse(prefix.subarray(0, newline).toString("utf8"));
        status = upstreamStatus;
        contentType = upstreamContentType;
        if (profileSynced === false) logger.log("warning", "personal_hermes.profile_name_sync_failed", { sandboxName });
        if (!Number.isInteger(status) || status < 200 || status > 599 || typeof contentType !== "string") {
          throw hermesChatUnavailable();
        }
        remainder = prefix.subarray(newline + 1);
        break;
      }
      if (!["application/json", "text/event-stream"].some((type) => contentType.startsWith(type))) {
        throw hermesChatUnavailable();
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
      }), { status, headers: { "content-type": contentType } });
    } catch {
      stop();
      await chunks.return?.().catch(() => undefined);
      throw hermesChatUnavailable();
    }
  };
}

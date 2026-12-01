import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { errorResponse, jsonResponse, problemResponse } from "../../../../../../http/responses";
import { getResourceCatalogService } from "../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
    const rawPath = String(event.context.params?.path ?? "").replace(/^\/+|\/+$/g, "");
    const service = await getResourceCatalogService(event.req);
    const origin = new URL(event.req.url).origin;
    const basePath = `${origin}/api/v1/projects/${encodeURIComponent(projectId)}/skills`;

    if (rawPath === ".well-known/agent-skills/index.json" || rawPath === "index.json") {
      const index = await service.skillDiscoveryIndex({ basePath });
      return jsonResponse(index, {
        headers: {
          "cache-control": "no-cache",
        },
      });
    }

    const artifactMatch = /^([^/]+)\/versions\/([^/]+)\/artifact$/.exec(rawPath);
    if (artifactMatch) {
      const name = decodeURIComponent(artifactMatch[1]!);
      const version = decodeURIComponent(artifactMatch[2]!);
      const artifact = await service.skillArtifact(name, version);
      const headers = new Headers({
        "access-control-expose-headers": "content-disposition, digest",
        "cache-control": "public, max-age=31536000, immutable",
        "content-disposition": `attachment; filename="${artifact.fileName}"`,
        "content-type": artifact.contentType,
        digest: artifact.digest,
      });
      const body = new Uint8Array(artifact.archive).buffer;
      return new Response(body, { headers });
    }

    const markdownMatch = /^([^/]+)\/SKILL\.md$/.exec(rawPath);
    if (markdownMatch) {
      const name = decodeURIComponent(markdownMatch[1]!);
      const { markdown, digest } = await service.skillMarkdown(name);
      return new Response(markdown, {
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          digest,
        },
      });
    }

    return problemResponse(404, "Skill discovery route was not found.");
  } catch (error) {
    return errorResponse(error);
  }
});

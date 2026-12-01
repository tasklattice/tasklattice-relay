import { defineHandler } from "nitro";
import { ResourceCatalogService } from "../../../../../../../catalog/resource-catalog-service";
import { errorResponse, jsonResponse, problemResponse } from "../../../../../../../http/responses";
import { ProjectStore } from "../../../../../../../projects/project-store";
import {
  requireProjectRuntimeBridge,
  requireProjectRuntimeCoordinator,
} from "../../../../../../../runtime-bridge/project-runtime-bridge-auth";

export default defineHandler(async (event) => {
  let projectId: string;
  const coordinatorInstanceId = decodeURIComponent(
    event.context.params?.coordinatorInstanceId ?? "",
  );
  try {
    const bridge = await requireProjectRuntimeBridge(event.req);
    await requireProjectRuntimeCoordinator(
      event.req,
      bridge,
      coordinatorInstanceId,
    );
    projectId = bridge.projectId;
  } catch (error) {
    return problemResponse(401, error instanceof Error ? error.message : "Unauthorized.");
  }

  try {
    const store = new ProjectStore(projectId);
    const instance = await store.get(coordinatorInstanceId);
    if (!instance) {
      return problemResponse(404, "Coordinator Instance was not found.");
    }
    const allowedSkillIds = instance.skillIds ?? [];
    const catalog = new ResourceCatalogService(store);
    const rawPath = String(event.context.params?.path ?? "").replace(/^\/+|\/+$/g, "");
    const bridgeBase = `/v1/skills/coordinators/${encodeURIComponent(coordinatorInstanceId)}`;

    if (rawPath === ".well-known/agent-skills/index.json" || rawPath === "index.json") {
      const index = await catalog.skillDiscoveryIndex({
        basePath: bridgeBase,
        skillIds: allowedSkillIds,
      });
      return jsonResponse(index, {
        headers: { "cache-control": "no-cache" },
      });
    }

    const artifactMatch = /^([^/]+)\/versions\/([^/]+)\/artifact$/.exec(rawPath);
    if (artifactMatch) {
      const name = decodeURIComponent(artifactMatch[1]!);
      const version = decodeURIComponent(artifactMatch[2]!);
      if (!allowedSkillIds.includes(name)) {
        return problemResponse(403, `Skill '${name}' is not assigned to this Instance.`);
      }
      const artifact = await catalog.skillArtifact(name, version);
      const headers = new Headers({
        "content-disposition": `attachment; filename="${artifact.fileName}"`,
        "content-type": artifact.contentType,
        digest: artifact.digest,
      });
      const body = new Uint8Array(artifact.archive).buffer;
      return new Response(body, { headers });
    }

    return problemResponse(404, "Runtime Bridge Skill route was not found.");
  } catch (error) {
    return errorResponse(error);
  }
});

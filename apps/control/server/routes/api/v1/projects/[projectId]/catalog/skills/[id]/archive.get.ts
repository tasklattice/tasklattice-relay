import { defineControlRoute } from "#server/infra/http/control-route";
import { getResourceCatalogService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const service = await getResourceCatalogService(event.req);
  const artifact = await service.skillArtifact(id);
  const headers = new Headers({
    "access-control-expose-headers": "content-disposition, digest",
    "content-disposition": `attachment; filename="${artifact.fileName}"`,
    "content-type": artifact.contentType,
    digest: artifact.digest,
  });
  const body = new Uint8Array(artifact.archive).buffer;
  return new Response(body, { headers });
});

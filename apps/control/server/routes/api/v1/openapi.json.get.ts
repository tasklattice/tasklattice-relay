import { defineHandler } from "nitro";
import { openApiDocument } from "#server/infra/api-contracts/openapi";
import { jsonResponse } from "#server/infra/http/responses";

export default defineHandler(() =>
  jsonResponse(openApiDocument, {
    headers: { "cache-control": "no-cache" },
  }),
);

import { defineHandler } from "nitro";
import { openApiDocument } from "#server/api-contracts/openapi";
import { jsonResponse } from "#server/http/responses";

export default defineHandler(() =>
  jsonResponse(openApiDocument, {
    headers: { "cache-control": "no-cache" },
  }),
);

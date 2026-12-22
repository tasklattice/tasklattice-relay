import { defineHandler } from "nitro";
import { handleDeveloperEvaluations } from "#server/domains/evaluations/evaluation-http";

export default defineHandler((event) =>
  handleDeveloperEvaluations(event.req, "listDatasets", event.context.params));

import { defineHandler } from "nitro";
import { handleDeveloperEvaluations } from "#server/evaluations/evaluation-http";

export default defineHandler((event) =>
  handleDeveloperEvaluations(event.req, "updateDataset", event.context.params));

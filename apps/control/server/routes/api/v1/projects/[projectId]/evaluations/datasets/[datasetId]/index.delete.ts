import { defineHandler } from "nitro";
import { handleDeveloperEvaluations } from "../../../../../../../../evaluations/evaluation-http";

export default defineHandler((event) =>
  handleDeveloperEvaluations(event.req, "deleteDataset", event.context.params));

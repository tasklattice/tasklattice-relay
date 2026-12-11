import { defineHandler } from "nitro";
import { handleDeveloperEvaluations } from "../../../../../../../../evaluations/evaluation-http";

export default defineHandler((event) =>
  handleDeveloperEvaluations(event.req, "exportRun", event.context.params));

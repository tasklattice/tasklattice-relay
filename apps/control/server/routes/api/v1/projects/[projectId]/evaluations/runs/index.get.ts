import { defineHandler } from "nitro";
import { handleDeveloperEvaluations } from "../../../../../../../evaluations/evaluation-http";

export default defineHandler((event) =>
  handleDeveloperEvaluations(event.req, "listRuns", event.context.params));

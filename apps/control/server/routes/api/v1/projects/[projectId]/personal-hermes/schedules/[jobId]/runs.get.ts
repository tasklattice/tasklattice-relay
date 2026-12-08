import { defineHandler } from "nitro";
import { handlePersonalHermesSchedules } from "../../../../../../../../works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesSchedules(event.req, "runs", event.context.params?.jobId));

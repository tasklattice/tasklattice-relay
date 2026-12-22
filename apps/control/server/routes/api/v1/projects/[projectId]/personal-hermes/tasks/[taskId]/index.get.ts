import { defineHandler } from "nitro";
import { handlePersonalHermesTasks } from "#server/domains/works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesTasks(event.req, "detail", event.context.params?.taskId));

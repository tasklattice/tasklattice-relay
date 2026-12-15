import { defineHandler } from "nitro";
import { handlePersonalHermesTasks } from "#server/works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesTasks(event.req, "delete", event.context.params?.taskId));

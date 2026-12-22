import { defineHandler } from "nitro";
import { handleMemoryTrajectories } from "#server/domains/trajectories/memory-trajectories-http";

export default defineHandler((event) =>
  handleMemoryTrajectories(event.req, "delete", event.context.params));

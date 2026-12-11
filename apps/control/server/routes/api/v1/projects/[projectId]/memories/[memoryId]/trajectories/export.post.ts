import { defineHandler } from "nitro";
import { handleMemoryTrajectories } from "../../../../../../../../trajectories/memory-trajectories-http";

export default defineHandler((event) =>
  handleMemoryTrajectories(event.req, "export", event.context.params));

import { defineHandler } from "nitro";
import { handleWorkRequest } from "#server/domains/works/work-http";
export default defineHandler((event) =>
  handleWorkRequest(event.req, "snapshot", event.context.params?.workId),
);

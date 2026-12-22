import { defineHandler } from "nitro";
import { handleAuthMe } from "#server/infra/auth/auth";

export default defineHandler((event) => handleAuthMe(event.req));

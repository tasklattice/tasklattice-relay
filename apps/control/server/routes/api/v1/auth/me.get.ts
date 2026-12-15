import { defineHandler } from "nitro";
import { handleAuthMe } from "#server/auth/auth";

export default defineHandler((event) => handleAuthMe(event.req));

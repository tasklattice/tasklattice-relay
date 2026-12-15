import { defineHandler } from "nitro";
import { handlePersonalHermesOverview } from "#server/works/personal-hermes-portal";

export default defineHandler((event) => handlePersonalHermesOverview(event.req));

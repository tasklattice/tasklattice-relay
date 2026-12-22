import { defineHandler } from "nitro";
import { handlePersonalHermesOverview } from "#server/domains/works/personal-hermes-portal";

export default defineHandler((event) => handlePersonalHermesOverview(event.req));

import { defineHandler } from "nitro";
import { handlePersonalHermesOverview } from "../../../../../../works/personal-hermes-portal";

export default defineHandler((event) => handlePersonalHermesOverview(event.req));

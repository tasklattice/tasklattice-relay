import { defineHandler } from "nitro";
import { handlePersonalHermes } from "#server/domains/works/personal-hermes-http";

export default defineHandler((event) => handlePersonalHermes(event.req, "set-template"));

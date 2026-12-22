import { defineHandler } from "nitro";
import { handlePersonalHermesFiles } from "#server/domains/works/personal-hermes-portal";

export default defineHandler((event) => handlePersonalHermesFiles(event.req, "download"));

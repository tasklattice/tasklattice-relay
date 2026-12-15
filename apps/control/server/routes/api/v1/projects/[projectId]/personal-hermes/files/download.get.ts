import { defineHandler } from "nitro";
import { handlePersonalHermesFiles } from "#server/works/personal-hermes-portal";

export default defineHandler((event) => handlePersonalHermesFiles(event.req, "download"));

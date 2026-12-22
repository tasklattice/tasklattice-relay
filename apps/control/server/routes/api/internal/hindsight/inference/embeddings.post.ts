import { defineHandler } from "nitro";
import { handleHindsightInference } from "#server/domains/hindsight-inference/hindsight-inference-route";

export default defineHandler((event) => handleHindsightInference(event.req, "embeddings"));

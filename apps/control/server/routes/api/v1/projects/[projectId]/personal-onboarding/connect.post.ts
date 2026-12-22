import { defineHandler } from "nitro";
import { handlePersonalOnboarding } from "#server/domains/projects/personal-onboarding-http";
export default defineHandler((event) => handlePersonalOnboarding(event.req, "connect"));

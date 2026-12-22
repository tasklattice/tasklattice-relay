import { definePlugin } from "nitro";
import {
  startSpiffeAdmissionWebhookServer,
  stopSpiffeAdmissionWebhookServer,
} from "../domains/identity/spiffe-admission-webhook";

export default definePlugin((nitro) => {
  startSpiffeAdmissionWebhookServer();
  nitro.hooks.hook("close", () => {
    stopSpiffeAdmissionWebhookServer();
  });
});

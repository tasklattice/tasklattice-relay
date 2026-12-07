import { definePlugin } from "nitro";
import {
  startSpiffeAdmissionWebhookServer,
  stopSpiffeAdmissionWebhookServer,
} from "../identity/spiffe-admission-webhook";

export default definePlugin((nitro) => {
  startSpiffeAdmissionWebhookServer();
  nitro.hooks.hook("close", () => {
    stopSpiffeAdmissionWebhookServer();
  });
});

import { defineHandler } from "nitro";
import {
  requireAuth,
  unauthorizedResponse,
} from "../../../../../../../auth/auth";
import {
  errorResponse,
  jsonResponse,
} from "../../../../../../../http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "../../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin", "developer", "auditor"]);
    const instanceId = decodeURIComponent(event.context.params?.instanceId ?? "");
    return jsonResponse(
      await (await getInstanceService(event.req)).getWorkloadIdentity(instanceId),
    );
  } catch (error) {
    return errorResponse(error);
  }
});

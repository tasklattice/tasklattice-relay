import { defineHandler } from "nitro";
import {
  requireAuth,
  unauthorizedResponse,
} from "../../../../../auth/auth";
import {
  errorResponse,
  jsonResponse,
} from "../../../../../http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin", "developer", "auditor"]);
    return jsonResponse(
      await (await getInstanceService(event.req)).getProjectWorkloadIdentity(),
    );
  } catch (error) {
    return errorResponse(error);
  }
});

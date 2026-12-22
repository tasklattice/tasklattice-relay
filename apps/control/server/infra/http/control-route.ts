import { defineHandler, type H3Event } from "nitro";
import { requireAuth, unauthorizedResponse } from "../auth/auth";
import { errorResponse, jsonResponse } from "./responses";

export type ControlRouteEvent = H3Event;
export type AuthenticatedControlRequest = Awaited<ReturnType<typeof requireAuth>>;

export interface ControlRouteContext {
  event: ControlRouteEvent;
  req: Request;
  auth: AuthenticatedControlRequest;
  actorId: string;
  params: Record<string, string | undefined>;
}

/**
 * Standard authenticated Nitro API route wrapper.
 * Preserves exact 401 unauthorizedResponse and RFC 9457 errorResponse semantics
 * while eliminating repeated auth/error boilerplate across route handlers.
 */
export function defineControlRoute(
  handler: (ctx: ControlRouteContext) => Promise<Response | unknown> | Response | unknown,
) {
  return defineHandler(async (event) => {
    let auth: AuthenticatedControlRequest;
    try {
      auth = await requireAuth(event.req);
    } catch (error) {
      return unauthorizedResponse(error);
    }
    try {
      const result = await handler({
        event,
        req: event.req,
        auth,
        actorId: auth.user.id,
        params: (event.context.params ?? {}) as Record<string, string | undefined>,
      });
      return result instanceof Response ? result : jsonResponse(result);
    } catch (error) {
      return errorResponse(error);
    }
  });
}

import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/auth", () => ({
  requireAuth: vi.fn(),
  unauthorizedResponse: vi.fn(
    () => new Response(JSON.stringify({ status: 401 }), { status: 401 }),
  ),
}));

import { requireAuth } from "../auth/auth";
import { defineControlRoute, type ControlRouteEvent } from "./control-route";
import { problemResponse } from "./responses";

const mockedRequireAuth = vi.mocked(requireAuth);

function fakeEvent(params: Record<string, string> = {}): ControlRouteEvent {
  return {
    req: new Request("http://localhost/api/v1/test"),
    context: { params },
  } as unknown as ControlRouteEvent;
}

describe("defineControlRoute", () => {
  it("returns 401 via unauthorizedResponse when authentication fails", async () => {
    mockedRequireAuth.mockRejectedValueOnce(new Error("Missing session"));
    const handler = defineControlRoute(() => ({ ok: true }));
    const res = await (handler as (e: ControlRouteEvent) => Promise<Response>)(fakeEvent());
    expect(res.status).toBe(401);
  });

  it("wraps plain return values as JSON and passes custom Response through", async () => {
    mockedRequireAuth.mockResolvedValue({
      user: { id: "u-1" },
    } as never);
    const jsonHandler = defineControlRoute(({ params }) => ({ id: params.id }));
    const res = await (jsonHandler as (e: ControlRouteEvent) => Promise<Response>)(
      fakeEvent({ id: "abc" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "abc" });

    const customHandler = defineControlRoute(() => problemResponse(404, "Missing."));
    const notFound = await (customHandler as (e: ControlRouteEvent) => Promise<Response>)(
      fakeEvent(),
    );
    expect(notFound.status).toBe(404);
  });

  it("maps handler errors to RFC 9457 Problem Details via errorResponse", async () => {
    mockedRequireAuth.mockResolvedValueOnce({ user: { id: "u-1" } } as never);
    const failing = defineControlRoute(() => {
      throw new Error("Widget not found.");
    });
    const res = await (failing as (e: ControlRouteEvent) => Promise<Response>)(fakeEvent());
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });
});

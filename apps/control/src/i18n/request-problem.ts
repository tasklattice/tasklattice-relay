import type { TFunction } from "i18next";

export class RequestProblem extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(code ?? String(status));
    this.name = "RequestProblem";
  }
}

export async function requireSuccessfulResponse(response: Response): Promise<void> {
  if (response.ok) return;
  const body = await response.json().catch(() => null) as { code?: unknown } | null;
  throw new RequestProblem(response.status, typeof body?.code === "string" ? body.code : undefined);
}

export function translateRequestProblem(error: unknown, t: TFunction<"common">): string {
  if (error instanceof RequestProblem) {
    if (error.status === 403) return t("request.forbidden");
    if (error.status === 404) return t("request.notFound");
    if (error.status === 400 || error.status === 422) return t("request.invalid");
    return t("request.failedStatus", { status: error.status });
  }
  return t("request.failed");
}

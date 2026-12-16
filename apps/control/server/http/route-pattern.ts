export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type MethodSpec = HttpMethod | readonly HttpMethod[];

/**
 * Safely splits and URI-decodes URL path segments. Returns `undefined` when any
 * segment contains malformed percent-encoding so callers fail closed.
 */
export function decodePathSegments(rawPath: string): string[] | undefined {
  const segments = rawPath.split("/").filter(Boolean);
  const decoded: string[] = [];
  for (const segment of segments) {
    try {
      decoded.push(decodeURIComponent(segment));
    } catch {
      return undefined;
    }
  }
  return decoded;
}

/**
 * Matches an HTTP method and decoded path segments against a compact pattern:
 * - Literal segment: `"instances"`
 * - Literal alternation: `"read|download"`
 * - Named parameter: `":id"` (captures single non-empty segment)
 * - Trailing wildcard: `"*"` (matches 0+ remaining segments) or `"+"` (1+ remaining segments)
 */
export function matchSegments(
  method: string,
  segments: readonly string[],
  allowedMethods: MethodSpec,
  pattern: string,
): Record<string, string> | undefined {
  const methodOk = typeof allowedMethods === "string"
    ? method === allowedMethods
    : allowedMethods.includes(method as HttpMethod);
  if (!methodOk) return undefined;

  const tokens = pattern ? pattern.split("/").filter(Boolean) : [];
  const params: Record<string, string> = {};

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token === "*") return params;
    if (token === "+") return segments.length > index ? params : undefined;

    const segment = segments[index];
    if (segment === undefined) return undefined;

    if (token.startsWith(":")) {
      params[token.slice(1)] = segment;
    } else if (token.includes("|")) {
      if (!token.split("|").includes(segment)) return undefined;
    } else if (segment !== token) {
      return undefined;
    }
  }

  return segments.length === tokens.length ? params : undefined;
}

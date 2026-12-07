export const hermesChatRoute = "/$projectId/chat/{-$conversationId}";

const conversationPrefix = "relay-works-";

export function hermesConversationSlug(id: string) {
  return id.slice(conversationPrefix.length);
}

export function hermesConversationId(slug: string) {
  return `${conversationPrefix}${slug}`;
}

export function hermesChatReturnPath(path: string | undefined) {
  return path && /^\/[a-z0-9][a-z0-9._-]*\/chat(?:\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?\/?$/i.test(path)
    ? path.replace(/\/$/, "")
    : undefined;
}

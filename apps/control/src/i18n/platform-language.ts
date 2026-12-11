import type { i18n } from "i18next";
import { defaultLanguage, LANGUAGE_COOKIE_NAME, normalizeLanguage, type SupportedLanguage } from "./config";

export function resolvedPlatformLanguage(instance: i18n): SupportedLanguage {
  return normalizeLanguage(instance.resolvedLanguage ?? instance.language) ?? defaultLanguage;
}

export function readPlatformLanguageCookie(cookies: string): SupportedLanguage | null {
  const prefix = `${LANGUAGE_COOKIE_NAME}=`;
  const value = cookies.split(";").map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(prefix));
  return normalizeLanguage(value?.slice(prefix.length));
}

export function bindDocumentLanguage(instance: i18n, element: Pick<HTMLElement, "lang">): () => void {
  const sync = () => { element.lang = resolvedPlatformLanguage(instance); };
  sync();
  instance.on("languageChanged", sync);
  return () => instance.off("languageChanged", sync);
}

export async function setPlatformLanguage(instance: i18n, language: SupportedLanguage): Promise<void> {
  if (resolvedPlatformLanguage(instance) !== language) {
    await instance.changeLanguage(language);
  }
  if (typeof document !== "undefined" && resolvedPlatformLanguage(instance) === language) {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LANGUAGE_COOKIE_NAME}=${language}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }
}

export function applyAccountLanguage(instance: i18n, language: SupportedLanguage): void {
  if (typeof document !== "undefined" && !readPlatformLanguageCookie(document.cookie)) {
    void setPlatformLanguage(instance, language);
  }
}

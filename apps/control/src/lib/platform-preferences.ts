import type { ThemePreference } from "@/services/personal-profile";
import { createLocaleFormatters } from "@/i18n/formatting";
import {
  defaultLanguage,
  normalizeLanguage,
  type SupportedLanguage,
} from "@/i18n/config";

const themeKey = "tali.account.theme";
const timezoneKey = "tali.account.timezone";
export const PREFERENCES_CHANGED_EVENT = "tali:preferences-changed";

export function detectedTimezone(): string {
  if (typeof Intl === "undefined") return "UTC";
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function getPlatformTheme(): ThemePreference {
  if (typeof window === "undefined") return "system";
  const value = window.localStorage.getItem(themeKey);
  return value === "light" || value === "dark" ? value : "system";
}

export function getPlatformLanguage(): SupportedLanguage {
  if (typeof window === "undefined") return defaultLanguage;
  return (
    normalizeLanguage(document.documentElement.lang) ??
    defaultLanguage
  );
}

export function getPlatformTimezone(): string {
  if (typeof window === "undefined") return "UTC";
  return window.localStorage.getItem(timezoneKey) || detectedTimezone();
}

export function applyPlatformDisplayPreferences(input: {
  theme: ThemePreference;
  timezone: string;
}): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(themeKey, input.theme);
  window.localStorage.setItem(timezoneKey, input.timezone);
  const dark =
    input.theme === "dark" ||
    (input.theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  window.dispatchEvent(
    new CustomEvent(PREFERENCES_CHANGED_EVENT, { detail: input }),
  );
}

export function formatPlatformDate(
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions = {},
): string {
  return createLocaleFormatters(getPlatformLanguage(), getPlatformTimezone()).formatDate(value, options);
}

export function formatPlatformDateTime(
  value: string | number | Date,
  options: Intl.DateTimeFormatOptions = {},
): string {
  return createLocaleFormatters(getPlatformLanguage(), getPlatformTimezone()).formatDateTime(value, options);
}

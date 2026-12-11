import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { usePlatformTimezone } from "./use-platform-timezone";
import { createLocaleFormatters } from "@/i18n/formatting";
import { resolvedPlatformLanguage } from "@/i18n/platform-language";

export function usePlatformFormatting() {
  const { i18n } = useTranslation();
  const locale = resolvedPlatformLanguage(i18n);
  const timeZone = usePlatformTimezone();
  return useMemo(() => createLocaleFormatters(locale, timeZone), [locale, timeZone]);
}

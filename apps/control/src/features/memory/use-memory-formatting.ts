import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import type { createLocaleFormatters } from "@/i18n/formatting";

export function createMemoryFormatters(
  { formatDateTime, formatRelativeTime }: ReturnType<typeof createLocaleFormatters>,
  t: TFunction<"memory">,
) {
  function formatMemoryDate(value: string | null | undefined, options?: Intl.DateTimeFormatOptions): string {
    if (!value) return t("never");
    if (Number.isNaN(Date.parse(value))) return t("unknown");
    return formatDateTime(value, options);
  }

  function formatRelativeMemoryDate(value: string | null | undefined): string {
    if (!value) return t("noActivity");
    const timestamp = Date.parse(value);
    if (Number.isNaN(timestamp)) return t("unknown");
    const minutes = Math.round((timestamp - Date.now()) / 60_000);
    if (Math.abs(minutes) < 60) return formatRelativeTime(minutes, "minute");
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 48) return formatRelativeTime(hours, "hour");
    const days = Math.round(hours / 24);
    if (Math.abs(days) < 60) return formatRelativeTime(days, "day");
    return formatMemoryDate(value, { timeStyle: undefined });
  }

  return { formatMemoryDate, formatRelativeMemoryDate };
}

export function useMemoryFormatting() {
  const { t } = useTranslation("memory");
  return createMemoryFormatters(usePlatformFormatting(), t);
}

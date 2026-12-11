import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { applyAccountLanguage } from "@/i18n/platform-language";
import { applyPlatformDisplayPreferences } from "@/lib/platform-preferences";
import { getPersonalProfile, personalProfileQueryKey } from "@/services/personal-profile";

export function AccountPreferencesSync() {
  const { i18n } = useTranslation();
  const { data } = useQuery({
    queryKey: personalProfileQueryKey,
    queryFn: getPersonalProfile,
    staleTime: 5 * 60_000,
  });
  const { language, theme, timezone } = data ?? {};

  useEffect(() => {
    if (theme && timezone) applyPlatformDisplayPreferences({ theme, timezone });
  }, [theme, timezone]);

  useEffect(() => {
    if (language) applyAccountLanguage(i18n, language);
  }, [i18n, language]);

  return null;
}

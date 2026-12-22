import { useEffect, type ReactNode } from "react";
import type { i18n } from "i18next";
import { I18nextProvider } from "react-i18next";
import { bindDocumentLanguage } from "@/i18n/platform-language";

export function PlatformI18nProvider({
  children,
  instance,
}: {
  children: ReactNode;
  instance: i18n;
}) {
  useEffect(() => bindDocumentLanguage(instance, document.documentElement), [instance]);
  return <I18nextProvider i18n={instance}>{children}</I18nextProvider>;
}


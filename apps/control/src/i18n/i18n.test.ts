import { afterEach, describe, expect, it, vi } from "vitest";
import {
  normalizeLanguage,
  resolveAcceptLanguage,
  resolveHydrationLanguage,
  resolveRequestLanguage,
  supportedLanguages,
} from "./config";
import { createPlatformI18n } from "./create-i18n";
import { createLocaleFormatters } from "./formatting";
import {
  applyAccountLanguage,
  bindDocumentLanguage,
  readPlatformLanguageCookie,
  resolvedPlatformLanguage,
  setPlatformLanguage,
} from "./platform-language";
import { i18nResources } from "./resources";

function resourceKeys(
  value: Record<string, unknown>,
  prefix = "",
): string[] {
  return Object.entries(value).flatMap(([key, nested]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return nested && typeof nested === "object"
      ? resourceKeys(nested as Record<string, unknown>, path)
      : [path];
  });
}

describe("platform i18n", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("distinguishes access configuration, origin, unavailable context and generic denial without exposing deployment settings", () => {
    for (const resources of Object.values(i18nResources)) {
      const messages = resources.access.error.messages;
      expect(new Set(Object.values(messages)).size).toBe(Object.keys(messages).length);
      expect(resources.access.actions.refreshAccess).toBeTruthy();
      for (const message of Object.values(messages)) {
        expect(message).not.toMatch(/public_urls|trust_proxy_headers|X-Forwarded|https?:\/\/|CONTROL_ORIGIN_|Request failed \(403\)/i);
      }
    }
  });

  it("keeps login feedback distinct without exposing deployment settings", () => {
    for (const resources of Object.values(i18nResources)) {
      const errors = resources.login.errors;
      expect(errors.configuration.title).not.toBe(errors.credentials.title);
      for (const message of Object.values(errors)) {
        expect(`${message.title} ${message.description}`).not.toMatch(
          /control\.|publicUrls|trustProxyHeaders|X-Forwarded|https?:\/\//i,
        );
      }
    }
  });

  it("normalizes supported browser language variants", () => {
    expect(normalizeLanguage("zh-Hans-CN")).toBe("zh-CN");
    expect(normalizeLanguage("zh-Hant-TW")).toBe("zh-TW");
    expect(normalizeLanguage("zh_HK")).toBe("zh-TW");
    expect(normalizeLanguage("en_GB")).toBe("en-US");
    expect(normalizeLanguage("ja-JP")).toBeNull();
  });

  it("resolves Accept-Language by quality and supported language", () => {
    expect(resolveAcceptLanguage("ja-JP, zh-CN;q=0.8, en-US;q=0.6")).toBe(
      "zh-CN",
    );
    expect(resolveAcceptLanguage("zh-CN;q=0.4, en-US;q=0.9")).toBe("en-US");
    expect(resolveAcceptLanguage("zh-Hant;q=0.9, zh-CN;q=0.8")).toBe(
      "zh-TW",
    );
    expect(resolveAcceptLanguage("ja-JP, ko-KR;q=0.8")).toBeNull();
  });

  it("creates isolated language instances with typed namespaces", () => {
    const english = createPlatformI18n("en-US");
    const chinese = createPlatformI18n("zh-CN");
    const traditionalChinese = createPlatformI18n("zh-TW");

    expect(english).not.toBe(chinese);
    expect(english.t("document.document", { ns: "help" })).toBe("Documentation");
    expect(chinese.t("document.document", { ns: "help" })).toBe("文档中心");
    expect(traditionalChinese.t("document.document", { ns: "help" })).toBe("文件中心");
  });

  it("checks common message keys and each locale's required plural forms", () => {
    const pluralSuffix = /_(zero|one|two|few|many|other)$/;
    const catalogs = supportedLanguages.map((language) => {
      const keys = resourceKeys(i18nResources[language]);
      const ordinary = keys.filter((key) => !pluralSuffix.test(key)).sort();
      const plurals = [...new Set(keys.filter((key) => pluralSuffix.test(key))
        .map((key) => key.replace(pluralSuffix, "")))].sort();
      return { language, keys: new Set(keys), ordinary, plurals };
    });
    const english = catalogs[0]!;
    for (const { language, keys, ordinary, plurals } of catalogs) {
      expect(ordinary, language).toEqual(english.ordinary);
      expect(plurals, language).toEqual(english.plurals);
      const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
      for (const key of plurals) {
        for (const form of forms) expect(keys.has(`${key}_${form}`), `${language}: ${key}_${form}`).toBe(true);
      }
    }
  });

  it("uses the server language during hydration even when the browser prefers English", () => {
    const serverLanguage = resolveRequestLanguage("zh-TW", "en-US,zh-CN;q=0.9");
    expect(resolveHydrationLanguage(serverLanguage, ["en-US"])).toBe("zh-TW");
    expect(resolveRequestLanguage(undefined, "zh-Hant, en-US;q=0.8")).toBe("zh-TW");
    const instance = createPlatformI18n(serverLanguage);
    const html = { lang: serverLanguage };
    const oldStorage = { getItem: vi.fn(() => "en-US") };
    vi.stubGlobal("window", { localStorage: oldStorage });
    const dispose = bindDocumentLanguage(instance, html);
    expect(html.lang).toBe("zh-TW");
    expect(resolvedPlatformLanguage(instance)).toBe("zh-TW");
    expect(oldStorage.getItem).not.toHaveBeenCalled();
    dispose();
  });

  it("uses the saved account language on a new browser and keeps explicit switches on reload", async () => {
    const html: { lang: string } = { lang: "en-US" };
    const browserDocument = { documentElement: html, cookie: "" };
    vi.stubGlobal("document", browserDocument);
    vi.stubGlobal("window", { location: { protocol: "https:" } });
    const instance = createPlatformI18n("en-US");
    const dispose = bindDocumentLanguage(instance, html);
    applyAccountLanguage(instance, "zh-CN");
    await vi.waitFor(() => expect(readPlatformLanguageCookie(browserDocument.cookie)).toBe("zh-CN"));
    expect(html.lang).toBe("zh-CN");

    await setPlatformLanguage(instance, "zh-TW");
    expect(html.lang).toBe("zh-TW");
    expect(browserDocument.cookie).toMatch(/; Secure$/);
    expect(instance.t("document.document", { ns: "help" })).toBe("文件中心");
    applyAccountLanguage(instance, "zh-CN");
    const nextSSR = resolveRequestLanguage(readPlatformLanguageCookie(browserDocument.cookie) ?? undefined, "en-US");
    expect(nextSSR).toBe("zh-TW");
    expect(resolvedPlatformLanguage(instance)).toBe("zh-TW");
    dispose();
  });

  it("formats numbers, currency, and dates in the selected locale and time zone", () => {
    const english = createLocaleFormatters("en-US", "UTC");
    const chinese = createLocaleFormatters("zh-TW", "Asia/Taipei");
    const date = "2026-12-11T19:30:00Z";
    expect(chinese.formatDateTime(date)).toBe(new Intl.DateTimeFormat("zh-TW", {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Taipei",
    }).format(new Date(date)));
    expect(chinese.formatDateTime(date)).not.toBe(english.formatDateTime(date));
    expect(chinese.formatNumber(10_000, { notation: "compact" })).toBe("1萬");
    expect(chinese.formatCurrency(100)).toBe(new Intl.NumberFormat("zh-TW", {
      style: "currency", currency: "USD",
    }).format(100));
  });

  it("interpolates values through the shared sidebar namespace", () => {
    const instance = createPlatformI18n("zh-CN");
    const t = instance.getFixedT("zh-CN", "sidebar");
    expect(t("account.openMenu", { displayName: "小林" })).toBe(
      "打开 小林 的账户菜单",
    );
  });

  it("localizes the access gateway and built-in role presentation", () => {
    const simplifiedChinese = createPlatformI18n("zh-CN");
    const traditionalChinese = createPlatformI18n("zh-TW");

    expect(simplifiedChinese.t("title", { ns: "access" })).toBe(
      "选择进入方式",
    );
    expect(
      simplifiedChinese.t("roles.projectAdministrator.label", {
        ns: "access",
      }),
    ).toBe("项目管理员");
    expect(traditionalChinese.t("actions.useAccess", { ns: "access" })).toBe(
      "使用此身分",
    );
  });

  it("loads Help UI copy from the same request-scoped instance", () => {
    const instance = createPlatformI18n("zh-CN");
    expect(instance.t("navigation.userGuides", { ns: "help" })).toBe(
      "使用文档",
    );
    expect(instance.t("topics.troubleshooting", { ns: "help" })).toBe(
      "故障排查",
    );
  });
});

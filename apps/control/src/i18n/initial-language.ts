import { createIsomorphicFn } from "@tanstack/react-start";
import {
  getCookie,
  getRequestHeader,
} from "@tanstack/react-start/server";
import {
  defaultLanguage,
  LANGUAGE_COOKIE_NAME,
  resolveHydrationLanguage,
  resolveRequestLanguage,
  type SupportedLanguage,
} from "./config";

export const getInitialLanguage = createIsomorphicFn()
  .server((): SupportedLanguage => {
    try {
      return resolveRequestLanguage(getCookie(LANGUAGE_COOKIE_NAME), getRequestHeader("accept-language"));
    } catch {
      // Router-focused tests and build-time callers do not have a Start request.
      return defaultLanguage;
    }
  })
  .client((): SupportedLanguage =>
    resolveHydrationLanguage(document.documentElement.lang, window.navigator.languages),
  );

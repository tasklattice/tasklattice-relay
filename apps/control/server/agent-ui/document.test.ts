import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { injectAgentDocument } from "./document";

function bootDocument(navigator = class {}, platform = "hermes") {
  const prefix = `/_agent-ui/session/${"a".repeat(43)}/`;
  const publicBase = "/project/instance/ui/";
  const href = `http://localhost:38080${publicBase}`;
  const fetch = vi.fn(async (_input: unknown, _options?: unknown) => new Response());
  const replace = vi.fn(), assign = vi.fn();
  const element = class { setAttribute() {} };
  const link = class {}, script = class {}, img = class {};
  for (const [type, property] of [[link, "href"], [script, "src"], [img, "src"]] as const) {
    Object.defineProperty(type.prototype, property, { configurable: true, get() { return ""; }, set() {} });
  }
  const xhr = class { open() {} };
  const history = {} as History;
  const window = { fetch, WebSocket: class {}, EventSource: class {}, addEventListener() {} };
  const html = injectAgentDocument("<head></head>", prefix, platform, publicBase);
  const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)![1]!;
  runInNewContext(bootstrap, { window, history, location: { href, replace, assign },
    document: { baseURI: new URL(prefix, href).href, addEventListener() {} },
    URL, Request, Navigator: navigator, Element: element, XMLHttpRequest: xhr,
    HTMLLinkElement: link, HTMLScriptElement: script, HTMLImageElement: img,
    setInterval() { return 0; }, clearInterval() {} });
  return { prefix, publicBase, href, fetch, replace, assign, history,
    navigator: new navigator(),
    window: window as typeof window & { localStorage: Storage; sessionStorage: Storage } };
}

describe("native Agent document navigation", () => {
  it("canonicalizes Hermes profile URLs without duplicating the public instance path", async () => {
    const { prefix, publicBase, href, fetch, replace, assign, history, window } = bootDocument();
    history.replaceState({}, "", publicBase.slice(0, -1) + "?profile=default");
    expect(replace).toHaveBeenLastCalledWith(href + "?profile=default");
    history.pushState({}, "", publicBase + "config?profile=default");
    expect(assign).toHaveBeenLastCalledWith(href + "config?profile=default");
    await window.fetch(new URL(publicBase.slice(0, -1) + "?profile=default", href));
    expect(fetch.mock.calls.at(-1)?.[0]).toBe(`http://localhost:38080${prefix}?profile=default`);
  });

  it("exposes unavailable origin-bound APIs as absent so Hermes can initialize its PTY", () => {
    const request = vi.fn(() => { throw new DOMException("Access to the Locks API is denied in this context", "SecurityError"); });
    const navigator = class {
      get locks() { return { request }; }
      get serviceWorker() { throw new DOMException("Opaque origin", "SecurityError"); }
    };
    expect(() => new navigator().locks.request()).toThrow("Locks API is denied");
    request.mockClear();

    const first = bootDocument(navigator);
    expect(first.navigator).not.toHaveProperty("locks");
    expect(first.navigator).not.toHaveProperty("serviceWorker");
    expect(request).not.toHaveBeenCalled();
    // Hermes' no-lock fallback is safe: attach identities are document-local.
    first.window.sessionStorage.setItem("hermes.pty.token.chat", "first-tab");
    const second = bootDocument();
    expect(second.window.sessionStorage.getItem("hermes.pty.token.chat")).toBeNull();
    expect(first.window.sessionStorage.getItem("hermes.pty.token.chat")).toBe("first-tab");
  });

  it("defaults OpenClaw Control UI system locale to English", () => {
    const zhNavigator = class {
      get language() { return "zh-CN"; }
      get languages() { return ["zh-CN", "zh"]; }
    };
    const openclaw = bootDocument(zhNavigator, "openclaw");
    expect((openclaw.navigator as { language: string }).language).toBe("en-US");
    expect((openclaw.navigator as { languages: string[] }).languages).toEqual(["en-US", "en"]);

    const hermes = bootDocument(class {
      get language() { return "zh-CN"; }
    }, "hermes");
    expect((hermes.navigator as { language: string }).language).toBe("zh-CN");
  });
});

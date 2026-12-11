import type { i18n } from "i18next";
import type { QueryClient } from "@tanstack/react-query";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from "@tanstack/react-router";
import { AuthGuard } from "@/components/auth/auth-guard";
import { AuthProvider } from "@/components/auth/auth-provider";
import { AccessContextGuard } from "@/components/auth/access-context-guard";
import { AccessContextProvider } from "@/components/auth/access-context-provider";
import { AppShell } from "@/components/layout/app-shell";
import { ProjectProvider } from "@/components/project/project-provider";
import { AccountPreferencesSync } from "@/components/providers/account-preferences-sync";
import { PlatformI18nProvider } from "@/components/providers/platform-i18n-provider";
import { getInitialLanguage } from "@/i18n/initial-language";
import appCss from "../styles.css?url";

export const Route = createRootRouteWithContext<{
  i18n: i18n;
  queryClient: QueryClient;
}>()({
  component: RootApplication,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      { title: "TaskLattice Relay" },
      {
        name: "description",
        content: "Schedule and operate isolated agents on Kubernetes.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
    ],
  }),
  shellComponent: RootDocument,
});

function RootApplication() {
  const { i18n: instance } = Route.useRouteContext();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isPublic = pathname === "/" || pathname === "/login";
  const isStandalone = pathname === "/access" || pathname === "/document" || pathname.startsWith("/document/");
  return (
    <PlatformI18nProvider instance={instance}>
      <AuthProvider>
        {isPublic ? (
          <Outlet />
        ) : (
          <AuthGuard>
            <AccountPreferencesSync />
            <AccessContextProvider>
              <ProjectProvider>
                {isStandalone ? (
                  <Outlet />
                ) : (
                  <AccessContextGuard>
                    <AppShell />
                  </AccessContextGuard>
                )}
              </ProjectProvider>
            </AccessContextProvider>
          </AuthGuard>
        )}
      </AuthProvider>
    </PlatformI18nProvider>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang={getInitialLanguage()} suppressHydrationWarning>
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{const t=localStorage.getItem('tali.account.theme')||'system';const d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}catch{}",
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

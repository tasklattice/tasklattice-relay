import { type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { platformSettingsSections, type PlatformSettingsSection, type UpdatePlatformSettingsInput } from "@tali/contracts";
import {
  Box, Building2, CheckCircle2, Container, Mail, Network,
  RefreshCw, ServerCog, Shield, ShieldAlert, ShieldCheck, Users,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  ContextSettingsMobileNavigation,
  ContextSettingsSidebar,
  type ContextSettingsSectionGroup,
} from "@/components/layout/context-settings-navigation";
import { ContextSidebarLayout } from "@/components/layout/context-sidebar-layout";
import {
  InfrastructureSettings,
  ModelProviderSettings,
  RuntimeImagesSettings,
  SandboxSettings,
} from "@/components/platform-settings/infrastructure-and-runtime-tabs";
import {
  DepartmentsSettings,
  PeopleSettings,
  RolePresetsSettings,
} from "@/components/platform-settings/organization-and-roles-tabs";
import { EmailSettings, SecuritySettings } from "@/components/platform-settings/security-and-email-tabs";
import { Button } from "@/components/ui/button";
import { useProject } from "@/hooks/use-project";
import { getPlatformSettings, platformSettingsQueryKey, updatePlatformSettings } from "@/services/platform-settings";

export const Route = createFileRoute("/platform/settings")({
  validateSearch: (search): { section?: PlatformSettingsSection } => ({
    ...(typeof search.section === "string"
      && platformSettingsSections.includes(search.section as PlatformSettingsSection)
      ? { section: search.section as PlatformSettingsSection }
      : {}),
  }),
  component: PlatformSettingsPage,
});

const sectionGroups = [
  {
    label: "People & access",
    items: [
      { id: "departments", label: "Departments", icon: Building2 },
      { id: "people", label: "People", icon: Users },
      { id: "project-roles", label: "Roles & Capabilities", icon: ShieldCheck },
    ],
  },
  {
    label: "Runtime & sandbox",
    items: [
      { id: "infrastructure", label: "Infrastructure", icon: ServerCog },
      { id: "runtime", label: "Runtime", icon: Container },
      { id: "sandbox", label: "Sandbox", icon: Box },
    ],
  },
  {
    label: "Integrations",
    items: [
      { id: "model-providers", label: "Model Providers", icon: Network },
      { id: "security", label: "Security & SSO", icon: Shield },
      { id: "email", label: "Email Delivery", icon: Mail },
    ],
  },
] as const satisfies readonly ContextSettingsSectionGroup<PlatformSettingsSection>[];

function PlatformSettingsPage() {
  const { user } = useAuth();
  const { currentProject } = useProject();
  const { section = "departments" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: platformSettingsQueryKey,
    queryFn: getPlatformSettings,
    enabled: user?.systemRole === "platform_administrator",
  });
  const save = useMutation({
    mutationFn: updatePlatformSettings,
    onSuccess: (updated) => {
      queryClient.setQueryData(platformSettingsQueryKey, updated);
    },
  });

  const changeSection = (next: PlatformSettingsSection) => {
    save.reset();
    void navigate({ replace: true, search: { section: next } });
  };
  const renderLayout = (content: ReactNode) => (
    <ContextSidebarLayout
      sidebarWidth="15rem"
      standaloneSidebar
      sidebar={(
        <ContextSettingsSidebar
          ariaLabel="Platform settings sections"
          disabled={user?.systemRole !== "platform_administrator"}
          groups={sectionGroups}
          header={(
            <>
              <strong className="font-display text-xl font-medium">Platform</strong>
              <span className="text-xs text-muted-foreground">Platform Administrator</span>
            </>
          )}
          section={section}
          onSectionChange={changeSection}
        />
      )}
      mobileNavigation={(
        <ContextSettingsMobileNavigation
          ariaLabel="Platform settings section"
          disabled={user?.systemRole !== "platform_administrator"}
          groups={sectionGroups}
          section={section}
          onSectionChange={changeSection}
        />
      )}
    >
      {content}
    </ContextSidebarLayout>
  );

  if (user?.systemRole !== "platform_administrator") {
    return renderLayout(
      <section className="mx-auto max-w-xl px-6 py-16 text-center" role="alert">
        <span className="mx-auto grid size-12 place-items-center rounded-full border bg-muted/35 text-muted-foreground">
          <ShieldAlert className="size-5" />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold tracking-[-0.02em]">Platform access required</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Platform Setting is available only to a Platform Administrator. Department
          and Project administrator roles do not inherit this platform scope.
        </p>
        {currentProject ? (
          <Button asChild variant="outline" className="mt-6">
            <Link to="/$projectId" params={{ projectId: currentProject.id }}>
              Return to Project
            </Link>
          </Button>
        ) : null}
      </section>,
    );
  }

  if (settings.isPending) return renderLayout(<PlatformSettingsSkeleton />);
  if (settings.error || !settings.data) {
    return renderLayout(
      <section className="mx-auto max-w-xl px-6 py-16 text-center" role="alert">
        <ShieldAlert className="mx-auto size-8 text-destructive" />
        <h1 className="mt-4 text-xl font-semibold">Platform settings unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {settings.error?.message ?? "The platform configuration could not be loaded."}
        </p>
        <Button className="mt-5" variant="outline" onClick={() => void settings.refetch()}>
          <RefreshCw />
          Try again
        </Button>
      </section>,
    );
  }

  const update = (input: UpdatePlatformSettingsInput) => save.mutate(input);

  return renderLayout(
    <div className="mx-auto w-full max-w-[1440px] space-y-6 p-5 sm:p-6 lg:p-8">
      {save.isSuccess ? (
        <p className="flex items-center gap-2 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">
          <CheckCircle2 className="size-4" />
          Platform settings saved as revision {save.data.revision}.
        </p>
      ) : null}
      {save.error ? (
        <p className="border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">
          {save.error.message}
        </p>
      ) : null}

      <section className="min-w-0">
        {section === "departments" ? <DepartmentsSettings /> : null}
        {section === "people" ? <PeopleSettings /> : null}
        {section === "project-roles" ? <RolePresetsSettings /> : null}
        {section === "infrastructure" ? <InfrastructureSettings settings={settings.data} /> : null}
        {section === "runtime" ? <RuntimeImagesSettings settings={settings.data} /> : null}
        {section === "sandbox" ? <SandboxSettings settings={settings.data} /> : null}
        {section === "model-providers" ? (
          <ModelProviderSettings
            key={`providers-${settings.data.revision}`}
            settings={settings.data}
            saving={save.isPending}
            onSave={update}
          />
        ) : null}
        {section === "security" ? <SecuritySettings settings={settings.data} /> : null}
        {section === "email" ? <EmailSettings settings={settings.data} /> : null}
      </section>
    </div>,
  );
}

function PlatformSettingsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1600px] p-5 sm:p-6 lg:p-8" aria-label="Loading Platform Setting">
      <div className="h-24 animate-pulse rounded-md bg-muted/65" />
      <div className="mt-7 grid gap-5 border-t pt-6 2xl:grid-cols-2">
        <div className="h-80 animate-pulse rounded-md bg-muted/45" />
        <div className="h-80 animate-pulse rounded-md bg-muted/35" />
      </div>
    </div>
  );
}

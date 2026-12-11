import { useTranslation } from "react-i18next";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  Check,
  Circle,
  CircleUserRound,
  Clock3,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { AccountAvatar } from "@/components/account/account-avatar";
import { useAccessContext } from "@/components/auth/access-context-provider";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { groupProjectCapabilities } from "@/features/account/permission-groups";
import {
  ProjectPermissionGroup,
  ProjectPermissionLegend,
} from "@/features/account/project-permission-group";
import { useProject } from "@/hooks/use-project";
import type { SupportedLanguage } from "@/i18n/config";
import { setPlatformLanguage } from "@/i18n/platform-language";
import { projectRoleToBuiltinRole } from "@/services/access-context";
import {
  applyPlatformDisplayPreferences,
  detectedTimezone,
} from "@/lib/platform-preferences";
import { cn } from "@/lib/utils";
import { projectRoleLabels, type Project } from "@/types/project";
import {
  getPersonalProfile,
  personalProfileQueryKey,
  resetLocalPassword,
  updatePersonalProfile,
  type PersonalProfile,
  type PersonalSsoIdentity,
  type ThemePreference,
} from "@/services/personal-profile";

export const Route = createFileRoute("/account")({
  validateSearch: (search): { section?: AccountSection } => {
    const section =
      search.section === "general" ||
      search.section === "access" ||
      search.section === "security"
        ? search.section
        : undefined;
    return section ? { section } : {};
  },
  component: MyAccountPage,
});

type AccountSection = "general" | "access" | "security";

const fallbackTimezones = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Europe/Berlin",
  "Europe/London",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Australia/Sydney",
];

function getSupportedTimezones(): string[] {
  const supportedValuesOf = (
    Intl as typeof Intl & {
      supportedValuesOf?: (key: "timeZone") => string[];
    }
  ).supportedValuesOf;
  const values = supportedValuesOf?.("timeZone") ?? fallbackTimezones;
  return Array.from(new Set(["UTC", detectedTimezone(), ...values])).sort();
}

function MyAccountPage() {
  const { t, i18n } = useTranslation("account");
  const navigate = Route.useNavigate();
  const { section = "general" } = Route.useSearch();
  const queryClient = useQueryClient();
  const { availableProjects, currentProject, refreshProjects } = useProject();
  const profile = useQuery({
    queryKey: personalProfileQueryKey,
    queryFn: getPersonalProfile,
  });
  const [language, setLanguage] = useState<SupportedLanguage>("en-US");
  const [theme, setTheme] = useState<ThemePreference>("system");
  const [timezone, setTimezone] = useState(detectedTimezone);
  const [now, setNow] = useState(() => new Date());
  const timezones = useMemo(getSupportedTimezones, []);

  useEffect(() => {
    if (!profile.data) return;
    setLanguage(profile.data.language);
    setTheme(profile.data.theme);
    setTimezone(profile.data.timezone);
  }, [profile.data]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const preferences = useMutation({
    mutationFn: () =>
      updatePersonalProfile({
        language,
        theme,
        timezone,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(personalProfileQueryKey, data);
      applyPlatformDisplayPreferences(data);
      void setPlatformLanguage(i18n, data.language);
    },
  });

  const chooseTheme = (nextTheme: ThemePreference) => {
    setTheme(nextTheme);
    applyPlatformDisplayPreferences({ theme: nextTheme, timezone });
  };

  const chooseLanguage = (nextLanguage: SupportedLanguage) => {
    setLanguage(nextLanguage);
    void setPlatformLanguage(i18n, nextLanguage);
  };

  const chooseTimezone = (nextTimezone: string) => {
    setTimezone(nextTimezone);
    applyPlatformDisplayPreferences({ theme, timezone: nextTimezone });
  };

  if (profile.isPending) {
    return (
      <div className="grid min-h-72 place-items-center text-sm text-muted-foreground">
        <Spinner />
        <span className="sr-only">{t("loadingAccount")}</span>
      </div>
    );
  }

  if (profile.error || !profile.data) {
    return (
      <div
        role="alert"
        className="border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive"
      >
        {profile.error?.message ?? t("accountIsUnavailable")}
      </div>
    );
  }

  const current = profile.data;
  const dirty =
    language !== current.language ||
    theme !== current.theme ||
    timezone !== current.timezone;
  const localTime = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  }).format(now);

  return (
    <div className="space-y-6">
      <PageHeader title={t("account")} />

      <Card variant="data" className="overflow-hidden">
        <Tabs
          value={section}
          onValueChange={(value) => {
            void navigate({
              replace: true,
              search: { section: value as AccountSection },
            });
          }}
        >
          <TabsList
            variant="line"
            className="w-full justify-start overflow-x-auto overflow-y-hidden border-b px-3"
          >
            <TabsTrigger value="general" className="h-10">
              <CircleUserRound />
              {t("general")}
            </TabsTrigger>
            <TabsTrigger value="access" className="h-10">
              <ShieldCheck />
              {t("access")}
            </TabsTrigger>
            <TabsTrigger value="security" className="h-10">
              <KeyRound />
              {t("security")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="mt-0">
            <div className="divide-y divide-border/70">
              <section className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center">
                <AccountAvatar
                  identity={current}
                  motion="always"
                  className="size-12 shrink-0 shadow-xs"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-sans text-base font-semibold text-foreground">
                      {current.displayName}
                    </h2>
                    <Badge variant="outline">
                      {current.hasPassword ? t("localAccount") : t("ssoAccount")}
                    </Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {current.email || current.username}
                  </p>
                </div>
                <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1 text-xs sm:text-right">
                  <dt className="text-muted-foreground">{t("username")}</dt>
                  <dd className="font-mono font-medium text-foreground">{current.username}</dd>
                  <dt className="text-muted-foreground">{t("projects")}</dt>
                  <dd className="font-medium tabular-nums text-foreground">{availableProjects.length}</dd>
                </dl>
              </section>

              <form
                className="divide-y divide-border/70"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  if (dirty) preferences.mutate();
                }}
              >
                <PreferenceRow title={t("theme")}>
                  <div className="grid max-w-md gap-2 sm:grid-cols-3">
                    {(
                      [
                        ["system", Monitor, "System"],
                        ["light", Sun, "Light"],
                        ["dark", Moon, "Dark"],
                      ] as const
                    ).map(([value, Icon, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={theme === value}
                        className={cn(
                          "flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/35",
                          theme === value &&
                            "border-primary/40 bg-primary/[0.07] text-link",
                        )}
                        onClick={() => chooseTheme(value)}
                      >
                        <Icon className="size-3.5" />
                        <span>{label}</span>
                        {theme === value ? (
                          <Check className="ml-auto size-3.5" />
                        ) : null}
                      </button>
                    ))}
                  </div>
                </PreferenceRow>

                <PreferenceRow title={t("language")}>
                  <div className="relative max-w-md">
                    <Languages
                      className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <select
                      id="account-language"
                      aria-label={t("language")}
                      className="flex h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                      value={language}
                      onChange={(event) =>
                        chooseLanguage(event.target.value as SupportedLanguage)
                      }
                    >
                      <option value="en-US">{t("englishUnitedStates")}</option>
                      <option value="zh-CN">简体中文</option>
                      <option value="zh-TW">繁體中文</option>
                    </select>
                  </div>
                </PreferenceRow>

                <PreferenceRow title={t("timeZone")}>
                  <div className="max-w-md space-y-1.5">
                    <select
                      id="account-timezone"
                      aria-label={t("timeZone")}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                      value={timezone}
                      onChange={(event) => chooseTimezone(event.target.value)}
                    >
                      {timezones.map((value) => (
                        <option key={value} value={value}>
                          {value.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                    <p className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-muted-foreground">
                      <Clock3 className="size-3.5" />
                      {localTime}
                    </p>
                  </div>
                </PreferenceRow>

                <div className="flex flex-wrap items-center gap-3 px-5 py-4 lg:pl-[17rem]">
                  <Button
                    variant="edit"
                    type="submit"
                    disabled={preferences.isPending || !dirty}
                  >
                    {preferences.isPending ? <Spinner /> : null}
                    {t("savePreferences")}
                  </Button>
                  {preferences.error ? (
                    <p className="text-xs text-destructive" role="alert">
                      {preferences.error.message}
                    </p>
                  ) : null}
                  {preferences.isSuccess && !dirty ? (
                    <p className="text-xs text-success" role="status">
                      {t("preferencesSaved")}
                    </p>
                  ) : null}
                </div>
              </form>
            </div>
          </TabsContent>

          <TabsContent value="access" className="mt-0">
            {currentProject ? (
              <AccessPanel
                project={currentProject}
                onAccessChanged={refreshProjects}
              />
            ) : (
              <p className="p-5 text-sm text-muted-foreground">
                {t("selectAProjectToReviewAccount")}
              </p>
            )}
          </TabsContent>

          <TabsContent value="security" className="mt-0">
            <SecurityPanel profile={current} />
          </TabsContent>
        </Tabs>
      </Card>
    </div>
  );
}

function SecurityPanel({ profile }: { profile: PersonalProfile }) {
  return (
    <div className="divide-y divide-border/70">
      {profile.ssoIdentity ? (
        <SsoIdentityPanel
          identity={profile.ssoIdentity}
          language={profile.language}
          timezone={profile.timezone}
        />
      ) : null}
      <PasswordPanel hasPassword={profile.hasPassword} />
    </div>
  );
}

function SsoIdentityPanel({
  identity,
  language,
  timezone,
}: {
  identity: PersonalSsoIdentity;
  language: SupportedLanguage;
  timezone: string;
}) {
  const { t } = useTranslation("account");
  const synchronizedAt = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: timezone,
  }).format(new Date(identity.synchronizedAt));

  return (
    <section className="p-5">
      <div className="max-w-5xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-muted-foreground" />
            <h2 className="font-sans text-sm font-semibold">{t("ssoIdentity")}</h2>
          </div>
          <Badge variant="outline">{identity.providerName}</Badge>
        </div>

        <dl className="mt-4 grid overflow-hidden rounded-md border text-sm sm:grid-cols-2">
          <SsoIdentityField label={t("providerId")} value={identity.providerId} />
          <SsoIdentityField label={t("subject")} value={identity.subject} />
          <SsoIdentityField label={t("issuer")} value={identity.issuer} />
          <SsoIdentityField label={t("groupClaim")} value={identity.groupClaim} />
          <SsoIdentityField
            label={t("scopes")}
            value={identity.scopes.length ? identity.scopes.join(" ") : t("notReported")}
          />
          <SsoIdentityField label={t("synchronized")} value={synchronizedAt} />
        </dl>

        <div className="mt-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              {t("resolvedGroups")}<code className="font-mono">{identity.groupClaim}</code>)
            </h3>
            <Badge variant="secondary" className="tabular-nums">{identity.groups.length}</Badge>
          </div>

          {identity.groupClaimError ? (
            <p
              className="mt-2.5 border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              {identity.groupClaimError}
            </p>
          ) : identity.groups.length ? (
            <ul className="mt-2.5 divide-y divide-border/70 overflow-hidden rounded-md border">
              {identity.groups.map((group) => (
                <li key={group} className="px-3 py-2">
                  <code className="break-all font-mono text-xs text-foreground">{group}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2.5 rounded-md border border-dashed px-4 py-4 text-center text-xs text-muted-foreground">
              {t("noGroupsPresentInClaim")}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function SsoIdentityField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border-b p-3 last:border-b-0 sm:odd:border-r sm:[&:nth-last-child(-n+2)]:border-b-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-all font-mono text-xs text-foreground">{value}</dd>
    </div>
  );
}

function PreferenceRow({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <div className="grid items-center gap-3 px-5 py-4 lg:grid-cols-[14rem_minmax(0,32rem)] lg:gap-8">
      <h3 className="font-sans text-sm font-medium text-foreground">{title}</h3>
      <div>{children}</div>
    </div>
  );
}

function AccessPanel({
  onAccessChanged,
  project,
}: {
  onAccessChanged: () => Promise<Project[]>;
  project: Project;
}) {
  const { t } = useTranslation("account");
  const { options: accessOptions, select: selectAccess } = useAccessContext();
  const [showAllPermissions, setShowAllPermissions] = useState(false);
  const roleSwitch = useMutation({
    mutationFn: async (role: Project["assignedRoles"][number]) => {
      const option = accessOptions.find((candidate) =>
        candidate.level === "project"
        && candidate.resourceId === project.id
        && candidate.roleId === projectRoleToBuiltinRole[role]
      );
      if (!option) throw new Error(t("roleUnavailable"));
      return selectAccess(option);
    },
    onSuccess: async (selected) => {
      await onAccessChanged();
      window.location.assign(selected.target);
    },
  });
  const permissionGroups = groupProjectCapabilities(
    project.effectiveCapabilities,
  );
  const totalCapabilities = permissionGroups.reduce(
    (total, group) => total + group.items.length,
    0,
  );
  const departmentRole = project.department.role === "administrator"
    ? t("departmentAdmin")
    : project.department.role === "member"
      ? t("departmentMember")
      : t("noDepartment");

  return (
    <div id="access-permissions" className="divide-y divide-border/70">
      <section className="px-5 py-4">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:max-w-3xl">
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">{t("department")}</dt>
            <dd className="mt-1 flex items-center gap-2 min-w-0">
              <span className="truncate font-medium text-foreground">
                {project.department.name}
              </span>
              <Badge variant="outline" className="shrink-0 font-normal">
                {departmentRole}
              </Badge>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">{t("currentProject")}</dt>
            <dd className="mt-1 truncate font-medium text-foreground">{project.name}</dd>
          </div>
        </dl>
      </section>

      <section className="p-5">
        <div className="max-w-5xl">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-sans text-sm font-semibold text-foreground">
              {t("assignedProjectRoles")}
            </h2>
            <Badge variant="secondary" className="tabular-nums">
              {project.assignedRoles.length}
            </Badge>
          </div>
          <div className="mt-3 divide-y divide-border/70 overflow-hidden rounded-md border">
            {project.assignedRoles.map((role) => {
              const current = role === project.activeRole;
              const switching =
                roleSwitch.isPending && roleSwitch.variables === role;
              return (
                <div
                  key={role}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/25"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/35 text-muted-foreground">
                    <ShieldCheck className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm font-medium text-foreground">
                      {projectRoleLabels[role]}
                    </strong>
                    <span className="block truncate text-xs text-muted-foreground">
                      {t(`roleDescriptions.${role}`)}
                    </span>
                  </span>
                  {current ? (
                    <StatusBadge label={t("active")} tone="success" />
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={roleSwitch.isPending}
                      onClick={() => roleSwitch.mutate(role)}
                    >
                      {switching ? <Spinner /> : null}
                      {t("switch")}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          {roleSwitch.error ? (
            <p className="mt-3 text-xs text-destructive" role="alert">
              {roleSwitch.error.message}
            </p>
          ) : null}
        </div>
      </section>

      <section className="p-5">
        <div className="max-w-6xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="font-sans text-sm font-semibold text-foreground">
                {t("effectivePermissions")}
              </h2>
              <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
                {project.effectiveCapabilities.length}/{totalCapabilities}
              </Badge>
            </div>
            <div className="flex items-center gap-3">
              {showAllPermissions ? <ProjectPermissionLegend /> : null}
              <div className="inline-flex rounded-md border bg-muted/30 p-0.5 text-xs">
                <button
                  type="button"
                  aria-pressed={!showAllPermissions}
                  onClick={() => setShowAllPermissions(false)}
                  className={cn(
                    "rounded-sm px-2.5 py-1 font-medium transition-colors",
                    !showAllPermissions
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("grantedOnly")}
                </button>
                <button
                  type="button"
                  aria-pressed={showAllPermissions}
                  onClick={() => setShowAllPermissions(true)}
                  className={cn(
                    "rounded-sm px-2.5 py-1 font-medium transition-colors",
                    showAllPermissions
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("all")}
                </button>
              </div>
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {permissionGroups
              .filter((group) =>
                showAllPermissions || group.items.some((item) => item.enabled),
              )
              .map((group, index) => (
                <ProjectPermissionGroup
                  key={group.id}
                  defaultOpen={index === 0}
                  items={group.items}
                  showAll={showAllPermissions}
                  title={group.title}
                />
              ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function PasswordPanel({ hasPassword }: { hasPassword: boolean }) {
  const { t } = useTranslation("account");
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisibility, setPasswordVisibility] = useState({
    current: false,
    new: false,
    confirm: false,
  });
  const reset = useMutation({
    mutationFn: () =>
      resetLocalPassword({
        currentPassword,
        newPassword,
      }),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordVisibility({ current: false, new: false, confirm: false });
      setOpen(false);
    },
  });

  const clearForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordVisibility({ current: false, new: false, confirm: false });
    reset.reset();
  };

  const setSheetOpen = (nextOpen: boolean) => {
    if (reset.isPending) return;
    setOpen(nextOpen);
    if (!nextOpen) clearForm();
  };

  if (!hasPassword) {
    return (
      <section className="p-5">
        <div className="max-w-3xl">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-muted-foreground" />
            <h2 className="font-sans text-sm font-semibold">{t("ssoManagedSignIn")}</h2>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
            {t("passwordMfaAndSignInPolicy")}
          </p>
        </div>
      </section>
    );
  }

  const matches = newPassword === confirmPassword;
  const longEnough = newPassword.length >= 12;
  const changed = currentPassword !== newPassword;
  const valid =
    currentPassword.length > 0 &&
    longEnough &&
    matches &&
    changed;

  return (
    <section className="p-5">
      <div className="max-w-4xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/35 text-muted-foreground">
              <KeyRound className="size-4" />
            </span>
            <div>
              <h2 className="font-sans text-sm font-semibold text-foreground">
                {t("localPassword")}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("updateThePasswordForLocalSign")}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              reset.reset();
              setOpen(true);
            }}
          >
            <KeyRound />
            {t("resetPassword")}
          </Button>
        </div>
        {reset.isSuccess ? (
          <p className="mt-3 text-xs text-success" role="status">
            {t("passwordUpdatedUseTheNewPassword")}
          </p>
        ) : null}
      </div>

      <Sheet open={open} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
          <SheetHeader className="shrink-0 gap-1 border-b px-5 py-4 pr-12 sm:px-6">
            <SheetTitle className="text-base">{t("resetPassword")}</SheetTitle>
            <SheetDescription className="text-xs leading-5">
              {t("chooseANewPasswordWithAt")}
            </SheetDescription>
          </SheetHeader>
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid) reset.mutate();
            }}
          >
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="current-password">
                    {t("currentPassword")}
                  </FieldLabel>
                  <InputGroup className="h-9 rounded-md">
                    <InputGroupInput
                      id="current-password"
                      autoComplete="current-password"
                      autoFocus
                      maxLength={128}
                      required
                      type={passwordVisibility.current ? "text" : "password"}
                      value={currentPassword}
                      onChange={(event) => {
                        if (reset.isError) reset.reset();
                        setCurrentPassword(event.target.value);
                      }}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        aria-label={passwordVisibility.current
                          ? t("hideCurrentPassword")
                          : t("showCurrentPassword")}
                        size="icon-sm"
                        onClick={() => setPasswordVisibility((visibility) => ({
                          ...visibility,
                          current: !visibility.current,
                        }))}
                      >
                        {passwordVisibility.current ? <EyeOff /> : <Eye />}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </Field>

                <Field
                  data-invalid={Boolean(newPassword) && (!longEnough || !changed)}
                >
                  <FieldLabel htmlFor="new-password">{t("newPassword")}</FieldLabel>
                  <InputGroup className="h-9 rounded-md">
                    <InputGroupInput
                      id="new-password"
                      autoComplete="new-password"
                      aria-describedby="new-password-requirements"
                      aria-invalid={Boolean(newPassword) && (!longEnough || !changed)}
                      minLength={12}
                      maxLength={128}
                      required
                      type={passwordVisibility.new ? "text" : "password"}
                      value={newPassword}
                      onChange={(event) => {
                        if (reset.isError) reset.reset();
                        setNewPassword(event.target.value);
                      }}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        aria-label={passwordVisibility.new
                          ? t("hideNewPassword")
                          : t("showNewPassword")}
                        size="icon-sm"
                        onClick={() => setPasswordVisibility((visibility) => ({
                          ...visibility,
                          new: !visibility.new,
                        }))}
                      >
                        {passwordVisibility.new ? <EyeOff /> : <Eye />}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  <FieldDescription
                    id="new-password-requirements"
                    className="space-y-1 text-xs"
                  >
                    <span
                      className={cn(
                        "flex items-center gap-1.5",
                        longEnough && "text-success",
                      )}
                    >
                      {longEnough ? (
                        <Check className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Circle className="size-3.5" aria-hidden="true" />
                      )}
                      {t("atLeast12Characters")}
                    </span>
                    <span
                      className={cn(
                        "flex items-center gap-1.5",
                        newPassword && changed ? "text-success" : undefined,
                      )}
                    >
                      {newPassword && changed ? (
                        <Check className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Circle className="size-3.5" aria-hidden="true" />
                      )}
                      {t("differentFromCurrentPassword")}
                    </span>
                  </FieldDescription>
                </Field>

                <Field data-invalid={Boolean(confirmPassword) && !matches}>
                  <FieldLabel htmlFor="confirm-password">
                    {t("confirmNewPassword")}
                  </FieldLabel>
                  <InputGroup className="h-9 rounded-md">
                    <InputGroupInput
                      id="confirm-password"
                      autoComplete="new-password"
                      aria-invalid={Boolean(confirmPassword) && !matches}
                      minLength={12}
                      maxLength={128}
                      required
                      type={passwordVisibility.confirm ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(event) => {
                        if (reset.isError) reset.reset();
                        setConfirmPassword(event.target.value);
                      }}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        aria-label={passwordVisibility.confirm
                          ? t("hideConfirmedPassword")
                          : t("showConfirmedPassword")}
                        size="icon-sm"
                        onClick={() => setPasswordVisibility((visibility) => ({
                          ...visibility,
                          confirm: !visibility.confirm,
                        }))}
                      >
                        {passwordVisibility.confirm ? <EyeOff /> : <Eye />}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  {confirmPassword && !matches ? (
                    <FieldError>{t("newPasswordsDoNotMatch")}</FieldError>
                  ) : null}
                </Field>
              </FieldGroup>
              {reset.error ? (
                <FieldError
                  className="mt-4 border-l-2 border-destructive bg-destructive/5 px-3 py-2"
                >
                  {reset.error.message}
                </FieldError>
              ) : null}
            </div>
            <SheetFooter className="shrink-0 flex-col-reverse items-stretch gap-2 border-t px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
              <Button
                type="button"
                variant="outline"
                disabled={reset.isPending}
                onClick={() => setSheetOpen(false)}
              >
                {t("cancel")}
              </Button>
              <Button
                variant="edit"
                type="submit"
                disabled={reset.isPending || !valid}
              >
                {reset.isPending ? <Spinner /> : <KeyRound />}
                {t("resetPassword")}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
    </section>
  );
}

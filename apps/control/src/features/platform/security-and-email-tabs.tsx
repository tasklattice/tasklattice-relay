import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  builtinProjectRoleIds,
  departmentRoleIds,
  externalRoleBindingInputSchema,
  formatFlatSsoGroupName,
  normalizeSsoGroupPrefix,
  platformRoleIds,
  type ExternalRoleBindingInput,
  type ExternalRoleBindingScope,
  type PlatformSecuritySettingsView,
  type PlatformSettingsView,
  type UpdatePlatformEmailSettingsInput,
  type ValidatePlatformEmailSettingsInput,
  type ValidatePlatformSsoSettingsInput,
} from "@tali/contracts";
import {
  CheckCircle2,
  KeyRound,
  PlugZap,
  Plus,
  Save,
  Shield,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { SettingsSection } from "@/components/layout/settings-section";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import {
  getPlatformOrganization,
  platformOrganizationQueryKey,
  platformSettingsQueryKey,
  replaceExternalRoleBindings,
  updatePlatformEmailSettings,
  updatePlatformSecuritySettings,
  validatePlatformEmailSettings,
  validatePlatformSsoSettings,
} from "@/services/platform-settings";
import { ReadOnlySetting, SecurityStatusRow } from "./settings-primitives";

export function SecuritySettings({ settings }: { settings: PlatformSettingsView }) {
  const { locale, timeZone } = usePlatformFormatting();
  const { security } = settings;
  const queryClient = useQueryClient();
  const [localAuthenticationEnabled, setLocalAuthenticationEnabled] = useState(
    security.localAuthenticationEnabled,
  );
  const [enabled, setEnabled] = useState(security.sso.enabled);
  const [displayName, setDisplayName] = useState(security.sso.displayName);
  const [issuer, setIssuer] = useState(security.sso.issuer);
  const [clientId, setClientId] = useState(security.sso.clientId);
  const [groupClaim, setGroupClaim] = useState(security.sso.groupClaim);
  const [groupPrefix, setGroupPrefix] = useState(security.sso.groupPrefix);
  const [clientSecret, setClientSecret] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const configBindings = security.sso.roleBindings.filter(
    (binding) => binding.source === "CONFIG",
  );
  const [bindings, setBindings] = useState<ExternalRoleBindingInput[]>(
    security.sso.roleBindings
      .filter((binding) => binding.source !== "CONFIG")
      .map((binding) => ({
        id: binding.id,
        enabled: binding.enabled,
        group: binding.group,
        scope: binding.scope,
        departmentId: binding.departmentId,
        projectId: binding.projectId,
        roleId: binding.roleId,
      })),
  );
  const [bindingSheetOpen, setBindingSheetOpen] = useState(false);

  const applySecurity = (updated: PlatformSecuritySettingsView) => {
    queryClient.setQueryData<PlatformSettingsView>(
      platformSettingsQueryKey,
      (current) => current
        ? { ...current, revision: current.revision + 1, security: updated }
        : current,
    );
    setEnabled(updated.sso.enabled);
    setLocalAuthenticationEnabled(updated.localAuthenticationEnabled);
    setDisplayName(updated.sso.displayName);
    setIssuer(updated.sso.issuer);
    setClientId(updated.sso.clientId);
    setGroupClaim(updated.sso.groupClaim);
    setGroupPrefix(updated.sso.groupPrefix);
    setClientSecret("");
    setClearSecret(false);
  };
  const validateSso = useMutation({ mutationFn: validatePlatformSsoSettings });
  const updateSecurity = useMutation({
    mutationFn: updatePlatformSecuritySettings,
    onSuccess: (updated) => {
      applySecurity(updated);
      validateSso.reset();
    },
  });
  const updateBindings = useMutation({
    mutationFn: (next: ExternalRoleBindingInput[]) =>
      replaceExternalRoleBindings({ bindings: next }),
    onSuccess: (updated) => {
      setBindings(updated
        .filter((binding) => binding.source !== "CONFIG")
        .map((binding) => ({
          id: binding.id,
          enabled: binding.enabled,
          group: binding.group,
          scope: binding.scope,
          departmentId: binding.departmentId,
          projectId: binding.projectId,
          roleId: binding.roleId,
        })));
      queryClient.setQueryData<PlatformSettingsView>(
        platformSettingsQueryKey,
        (current) => current
          ? {
              ...current,
              security: {
                ...current.security,
                sso: { ...current.security.sso, roleBindings: updated },
              },
            }
          : current,
      );
      setBindingSheetOpen(false);
    },
  });
  const normalizedPrefix = normalizeSsoGroupPrefix(groupPrefix);
  const dirty = localAuthenticationEnabled !== security.localAuthenticationEnabled
    || enabled !== security.sso.enabled
    || displayName !== security.sso.displayName
    || issuer !== security.sso.issuer
    || clientId !== security.sso.clientId
    || groupClaim !== security.sso.groupClaim
    || normalizedPrefix !== security.sso.groupPrefix
    || Boolean(clientSecret)
    || clearSecret;
  const configuredSecret = Boolean(clientSecret)
    || (security.sso.clientSecretConfigured && !clearSecret);
  const clientSecretUpdate: ValidatePlatformSsoSettingsInput["sso"]["clientSecret"] = clientSecret
    ? { action: "replace", value: clientSecret }
    : clearSecret
      ? { action: "clear" }
      : { action: "preserve" };
  const complete = (localAuthenticationEnabled || enabled) && (!enabled
    || (Boolean(displayName.trim())
      && Boolean(issuer.trim())
      && Boolean(clientId.trim())
      && Boolean(groupClaim.trim())
      && configuredSecret));
  const validationComplete = complete;
  const busy = updateSecurity.isPending
    || validateSso.isPending
    || updateBindings.isPending;
  const editable = security.canEditOnline && !busy;
  const draftChanged = () => {
    updateSecurity.reset();
    validateSso.reset();
  };

  const save = () => {
    if (!validateSso.data) return;
    updateSecurity.mutate({
      localAuthenticationEnabled,
      sso: {
        clientId: clientId.trim(),
        clientSecret: clientSecretUpdate,
        displayName: displayName.trim(),
        enabled,
        groupClaim: groupClaim.trim(),
        groupPrefix: normalizedPrefix,
        issuer: issuer.trim(),
      },
      validationToken: validateSso.data.validationToken,
    });
  };

  const validate = () => {
    validateSso.mutate({
      localAuthenticationEnabled,
      sso: {
        clientId: clientId.trim(),
        clientSecret: clientSecretUpdate,
        displayName: displayName.trim(),
        enabled,
        groupClaim: groupClaim.trim(),
        groupPrefix: normalizedPrefix,
        issuer: issuer.trim(),
      },
    });
  };

  return (
    <SettingsSection
      title="Authentication & SSO"
      description="Local sign-in and enterprise SSO. Validate changes before applying them."
      action={<Badge variant="outline" className="border-primary/25 text-link">Validation required</Badge>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SecurityStatusRow icon={KeyRound} title="Local authentication" description="Username and password sign-in for locally managed accounts." enabled={localAuthenticationEnabled} />
        <SecurityStatusRow icon={Shield} title={displayName || "Enterprise SSO"} description="OIDC discovery, PKCE, and ID-token verification through Better Auth." enabled={enabled} />
      </div>

      {security.configurationError ? (
        <p className="mt-5 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">
          {security.configurationError} Replace the Client secret and save.
        </p>
      ) : null}
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <div className="flex min-h-11 items-center justify-between gap-4 rounded-md border px-3 py-2 lg:col-span-2">
          <span><Label htmlFor="security-local-enabled">Enable local authentication</Label><span className="mt-0.5 block text-xs text-muted-foreground">Keep enabled until a validated SSO administrator can recover access.</span></span>
          <Switch id="security-local-enabled" disabled={!editable} checked={localAuthenticationEnabled} onCheckedChange={(next) => { draftChanged(); setLocalAuthenticationEnabled(next); }} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="security-oidc-display-name">Provider display name</Label>
          <Input id="security-oidc-display-name" className="h-11" disabled={!editable} value={displayName} onChange={(event) => { draftChanged(); setDisplayName(event.target.value); }} placeholder="Company SSO" />
        </div>
        <div className="flex min-h-11 items-center justify-between gap-4 self-end rounded-md border px-3 py-2">
          <span><Label htmlFor="security-oidc-enabled">Enable OIDC sign-in</Label><span className="mt-0.5 block text-xs text-muted-foreground">Discovery is validated before activation.</span></span>
          <Switch id="security-oidc-enabled" disabled={!editable} checked={enabled} onCheckedChange={(next) => { draftChanged(); setEnabled(next); }} />
        </div>
        <div className="space-y-2 lg:col-span-2">
          <Label htmlFor="security-oidc-issuer">OIDC issuer</Label>
          <Input id="security-oidc-issuer" type="url" className="h-11 font-mono text-xs" disabled={!editable} value={issuer} onChange={(event) => { draftChanged(); setIssuer(event.target.value); }} placeholder="https://identity.example.com/realms/tali" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="security-oidc-client-id">Client ID</Label>
          <Input id="security-oidc-client-id" className="h-11 font-mono text-xs" disabled={!editable} value={clientId} onChange={(event) => { draftChanged(); setClientId(event.target.value); }} placeholder="tali-control-plane" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="security-oidc-group-claim">Group claim</Label>
          <Input id="security-oidc-group-claim" className="h-11 font-mono text-xs" disabled={!editable} value={groupClaim} onChange={(event) => { draftChanged(); setGroupClaim(event.target.value); }} placeholder="groups" />
        </div>
        <div className="space-y-2 lg:col-span-2">
          <Label htmlFor="security-oidc-group-prefix">Flat Group prefix (auto-resolution)</Label>
          <Input
            id="security-oidc-group-prefix"
            className="h-11 font-mono text-xs"
            disabled={!editable}
            value={groupPrefix}
            onChange={(event) => { draftChanged(); setGroupPrefix(event.target.value); }}
            placeholder="TALI_ (leave empty to disable prefix auto-resolution)"
          />
          {normalizedPrefix ? (
            <p className="font-mono text-[11px] leading-5 text-muted-foreground">
              {normalizedPrefix}PLATFORM_ADMIN · {normalizedPrefix}DEPT_&lt;dept&gt;_ADMIN · {normalizedPrefix}PROJ_&lt;project&gt;_DEVELOPER
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="security-oidc-client-secret">Client secret</Label>
          <Input
            id="security-oidc-client-secret"
            type="password"
            autoComplete="new-password"
            className="h-11 font-mono text-xs"
            disabled={!editable}
            value={clientSecret}
            onChange={(event) => {
              draftChanged();
              setClientSecret(event.target.value);
              if (event.target.value) setClearSecret(false);
            }}
            placeholder={security.sso.clientSecretConfigured ? "Leave blank to keep current secret" : "Enter Client secret"}
          />
          <label className="flex min-h-9 cursor-pointer items-center gap-3 text-xs text-muted-foreground">
            <Switch
              disabled={!editable || Boolean(clientSecret)}
              checked={clearSecret}
              onCheckedChange={(next) => { draftChanged(); setClearSecret(next); }}
              aria-label="Clear stored Client secret"
            />
            Clear the stored Client secret on save
          </label>
        </div>
        <div className="space-y-3">
          {security.sso.callbackUrls.map((url, index) => (
            <ReadOnlySetting key={url} id={`security-oidc-callback-${index}`} label={`Callback URL${security.sso.callbackUrls.length > 1 ? ` ${index + 1}` : ""}`} value={url} />
          ))}
        </div>
      </div>
      <div className="mt-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold">Validate and apply</h3>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Validation checks the local recovery credential and, when enabled, OIDC Discovery and JWKS.</p>
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            <Button className="h-11" variant="outline" disabled={!editable || !validationComplete} onClick={validate}>
              {validateSso.isPending ? <Spinner /> : <ShieldCheck />}
              Validate security
            </Button>
            <Button className="h-11" disabled={!editable || !dirty || !complete || !validateSso.isSuccess} onClick={save}>
              {updateSecurity.isPending ? <Spinner /> : <Save />}
              Save verified security
            </Button>
          </div>
        </div>
        {dirty && !validateSso.isSuccess ? (
          <p className="mt-3 text-xs text-muted-foreground">Validation is required before the authentication configuration can be saved.</p>
        ) : null}
        {validateSso.data ? (
          <div className="mt-4 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200" role="status">
            <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4" />Authentication configuration validated</p>
            <p className="mt-1 text-xs leading-5">{validateSso.data.localCredentialReady ? "The local recovery credential is ready. " : ""}{enabled ? `Discovery issuer matched and ${validateSso.data.signingKeyCount} JWKS signing ${validateSso.data.signingKeyCount === 1 ? "key was" : "keys were"} found. ` : ""}Save before {new Date(validateSso.data.expiresAt).toLocaleTimeString(locale, { timeZone })}.</p>
          </div>
        ) : null}
        {validateSso.error ? <p className="mt-4 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{validateSso.error.message}</p> : null}
        {updateSecurity.isSuccess ? <p className="mt-4 flex items-center gap-2 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status"><CheckCircle2 className="size-4" />Authentication settings applied to new requests.</p> : null}
        {updateSecurity.error ? <p className="mt-4 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{updateSecurity.error.message}</p> : null}
      </div>
      <div className="mt-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold">Explicit Group role bindings</h3>
            <p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground">
              Map pre-existing corporate SSO Groups (via config file or UI) directly to a Platform, Department, or Project Role alongside automatic prefix resolution.
            </p>
          </div>
          <Button className="h-11" variant="outline" disabled={!editable} onClick={() => { updateBindings.reset(); setBindingSheetOpen(true); }}>
            <Plus />
            Add binding
          </Button>
        </div>
        {configBindings.length || bindings.length ? (
          <div className="mt-4 divide-y border-y">
            {configBindings.map((binding) => {
              const target = binding.scope === "PLATFORM"
                ? "Platform"
                : binding.scope === "DEPARTMENT"
                  ? `Department · ${binding.departmentName ?? binding.departmentId ?? "Unresolved"}`
                  : `Project · ${binding.projectName ?? binding.projectId ?? "Unresolved"}`;
              return (
                <div key={binding.id} className="grid min-w-0 gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_14rem_15rem_auto] lg:items-center">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-mono text-xs font-medium" title={binding.group}>{binding.group}</p>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">Config</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{target}</p>
                  </div>
                  <code className="text-xs font-semibold">{binding.roleId}</code>
                  <div className="text-xs text-muted-foreground">
                    {binding.lastMatchedAt
                      ? `Last matched ${new Date(binding.lastMatchedAt).toLocaleString(locale, { timeZone })}`
                      : "Not matched yet"}
                  </div>
                  <div className="flex items-center justify-end text-xs text-muted-foreground">
                    {binding.enabled ? "Enabled" : "Disabled"}
                  </div>
                </div>
              );
            })}
            {bindings.map((binding) => {
              const view = security.sso.roleBindings.find(({ id }) => id === binding.id);
              const target = binding.scope === "PLATFORM"
                ? "Platform"
                : binding.scope === "DEPARTMENT"
                  ? `Department · ${view?.departmentName ?? binding.departmentId}`
                  : `Project · ${view?.projectName ?? binding.projectId}`;
              return (
                <div key={binding.id ?? binding.group} className="grid min-w-0 gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_14rem_15rem_auto] lg:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium" title={binding.group}>{binding.group}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{target}</p>
                  </div>
                  <code className="text-xs font-semibold">{binding.roleId}</code>
                  <div className="text-xs text-muted-foreground">
                    {view?.lastMatchedAt
                      ? `Last matched ${new Date(view.lastMatchedAt).toLocaleString(locale, { timeZone })}`
                      : "Not matched yet"}
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Switch
                      checked={binding.enabled}
                      disabled={!editable}
                      aria-label={`${binding.enabled ? "Disable" : "Enable"} ${binding.group}`}
                      onCheckedChange={(checked) => {
                        updateBindings.reset();
                        updateBindings.mutate(bindings.map((item) =>
                          item === binding ? { ...item, enabled: checked } : item,
                        ));
                      }}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-11"
                      disabled={!editable}
                      aria-label={`Delete ${binding.group}`}
                      onClick={() => {
                        updateBindings.reset();
                        updateBindings.mutate(bindings.filter((item) => item !== binding));
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 border-y py-8 text-center text-sm text-muted-foreground">
            No explicit Group role bindings configured.{normalizedPrefix ? ` Groups matching prefix ${normalizedPrefix} are resolved automatically on login.` : ""}
          </div>
        )}
        {updateBindings.isSuccess ? (
          <p className="mt-4 flex items-center gap-2 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">
            <CheckCircle2 className="size-4" />Group role bindings saved.
          </p>
        ) : null}
        {updateBindings.error ? (
          <p className="mt-4 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{updateBindings.error.message}</p>
        ) : null}
      </div>
      <ExternalRoleBindingSheet
        {...(updateBindings.error ? { error: updateBindings.error.message } : {})}
        groupPrefix={normalizedPrefix}
        open={bindingSheetOpen}
        onOpenChange={setBindingSheetOpen}
        pending={updateBindings.isPending}
        onSave={(binding) => {
          updateBindings.reset();
          updateBindings.mutate([...bindings, binding]);
        }}
      />
      <div className="mt-6 border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3 text-xs leading-5 text-amber-900 dark:text-amber-200">
        Authentication policy and the Client secret are stored in the Platform database. The secret is encrypted and is never returned to the browser.
      </div>
    </SettingsSection>
  );
}

const externalRoleLabels: Record<ExternalRoleBindingInput["roleId"], string> = {
  ROLE_PLATFORM_ADMIN: "Platform Administrator",
  ROLE_DEPARTMENT_ADMIN: "Department Administrator",
  ROLE_DEPARTMENT_MEMBER: "Department Member",
  ROLE_PROJECT_ADMIN: "Project Administrator",
  ROLE_AUDITOR: "Auditor",
  ROLE_AGENT_DEVELOPER: "Agent Developer",
  ROLE_USER: "User",
  ROLE_REVIEWER: "Reviewer",
};

function ExternalRoleBindingSheet({
  error,
  groupPrefix,
  onOpenChange,
  onSave,
  open,
  pending,
}: {
  error?: string;
  groupPrefix: string;
  onOpenChange: (open: boolean) => void;
  onSave: (binding: ExternalRoleBindingInput) => void;
  open: boolean;
  pending: boolean;
}) {
  const organization = useQuery({
    queryKey: platformOrganizationQueryKey,
    queryFn: getPlatformOrganization,
    enabled: open,
  });
  const [scope, setScope] = useState<ExternalRoleBindingScope>("PROJECT");
  const [departmentId, setDepartmentId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [roleId, setRoleId] = useState<ExternalRoleBindingInput["roleId"]>(
    "ROLE_AGENT_DEVELOPER",
  );
  const [customGroup, setCustomGroup] = useState("");
  const [groupTouched, setGroupTouched] = useState(false);

  const selectedDepartment = organization.data?.departments.find(
    (department) => department.id === departmentId,
  );
  const selectedProject = selectedDepartment?.projects.find(
    (project) => project.id === projectId,
  );
  const roleOptions: readonly ExternalRoleBindingInput["roleId"][] =
    scope === "PLATFORM"
      ? platformRoleIds
      : scope === "DEPARTMENT"
        ? departmentRoleIds
        : builtinProjectRoleIds;
  const suggestedGroup = formatFlatSsoGroupName({
    prefix: groupPrefix || "TALI_",
    scope,
    departmentName: selectedDepartment?.name ?? null,
    projectName: selectedProject?.name ?? null,
    roleId,
  }) ?? "";
  const effectiveGroup = groupTouched ? customGroup : (customGroup || suggestedGroup);
  const draft: ExternalRoleBindingInput = {
    enabled: true,
    group: effectiveGroup.trim(),
    scope,
    departmentId: scope === "PLATFORM" ? null : departmentId || null,
    projectId: scope === "PROJECT" ? projectId || null : null,
    roleId,
  };
  const valid = externalRoleBindingInputSchema.safeParse(draft).success;

  const reset = () => {
    setScope("PROJECT");
    setDepartmentId("");
    setProjectId("");
    setRoleId("ROLE_AGENT_DEVELOPER");
    setCustomGroup("");
    setGroupTouched(false);
  };
  const close = () => {
    if (pending) return;
    reset();
    onOpenChange(false);
  };
  const changeScope = (next: ExternalRoleBindingScope) => {
    setScope(next);
    setDepartmentId("");
    setProjectId("");
    setRoleId(
      next === "PLATFORM"
        ? "ROLE_PLATFORM_ADMIN"
        : next === "DEPARTMENT"
          ? "ROLE_DEPARTMENT_ADMIN"
          : "ROLE_AGENT_DEVELOPER",
    );
  };

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => next ? onOpenChange(true) : close()}
      eyebrow="Security & SSO"
      title="New Group role binding"
      width="md"
      footer={(
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={close}>Cancel</Button>
          <Button type="submit" form="external-role-binding-form" disabled={pending || !valid}>
            {pending ? <Spinner /> : <Plus />}Save binding
          </Button>
        </>
      )}
    >
      <form
        id="external-role-binding-form"
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onSave(draft);
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="binding-scope" required>Scope</Label>
          <Select value={scope} onValueChange={(value) => changeScope(value as ExternalRoleBindingScope)} required>
            <SelectTrigger id="binding-scope" size="lg" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="PLATFORM">Platform</SelectItem>
              <SelectItem value="DEPARTMENT">Department</SelectItem>
              <SelectItem value="PROJECT">Project</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {scope !== "PLATFORM" ? (
          <div className="space-y-2">
            <Label htmlFor="binding-department" required>Department</Label>
            <Select value={departmentId} onValueChange={(value) => { setDepartmentId(value); setProjectId(""); }} required>
              <SelectTrigger id="binding-department" size="lg" className="w-full"><SelectValue placeholder={organization.isPending ? "Loading Departments…" : "Select Department"} /></SelectTrigger>
              <SelectContent>
                {organization.data?.departments.map((department) => (
                  <SelectItem key={department.id} value={department.id}>{department.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {scope === "PROJECT" ? (
          <div className="space-y-2">
            <Label htmlFor="binding-project" required>Project</Label>
            <Select value={projectId} onValueChange={setProjectId} disabled={!departmentId} required>
              <SelectTrigger id="binding-project" size="lg" className="w-full"><SelectValue placeholder="Select Project" /></SelectTrigger>
              <SelectContent>
                {selectedDepartment?.projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="binding-role" required>Role</Label>
          <Select value={roleId} onValueChange={(value) => setRoleId(value as ExternalRoleBindingInput["roleId"])} required>
            <SelectTrigger id="binding-role" size="lg" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {roleOptions.map((role) => (
                <SelectItem key={role} value={role}>{externalRoleLabels[role]} · {role}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="binding-group" required>SSO Group name</Label>
            {suggestedGroup && effectiveGroup !== suggestedGroup ? (
              <button
                type="button"
                className="text-xs font-medium text-link hover:underline"
                onClick={() => { setCustomGroup(suggestedGroup); setGroupTouched(true); }}
              >
                Use {suggestedGroup}
              </button>
            ) : null}
          </div>
          <Input
            id="binding-group"
            className="h-11 font-mono text-xs"
            value={effectiveGroup}
            onChange={(event) => { setCustomGroup(event.target.value); setGroupTouched(true); }}
            placeholder={suggestedGroup || "CORP_SRE_ONCALL"}
            required
          />
        </div>
        {error ? (
          <p className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>
        ) : null}
      </form>
    </EntitySheet>
  );
}

export function EmailSettings({ settings }: { settings: PlatformSettingsView }) {
  const { email } = settings;
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(email.enabled);
  const [host, setHost] = useState(email.host);
  const [port, setPort] = useState(email.port);
  const [secure, setSecure] = useState(email.secure);
  const [username, setUsername] = useState(email.username);
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [fromAddress, setFromAddress] = useState(email.fromAddress);
  const [fromName, setFromName] = useState(email.fromName);
  const [replyTo, setReplyTo] = useState(email.replyTo);
  const updateEmail = useMutation({
    mutationFn: updatePlatformEmailSettings,
    onSuccess: (updated) => {
      queryClient.setQueryData<PlatformSettingsView>(
        platformSettingsQueryKey,
        (current) => current ? { ...current, revision: current.revision + 1, email: updated } : current,
      );
      setPassword("");
      setClearPassword(false);
    },
  });
  const validateEmail = useMutation({
    mutationFn: validatePlatformEmailSettings,
  });
  const draftChanged = () => {
    updateEmail.reset();
  };
  const connectionChanged = () => {
    draftChanged();
    validateEmail.reset();
  };
  const passwordConfigured = Boolean(password)
    || (email.passwordConfigured && !clearPassword);
  const passwordUpdate: UpdatePlatformEmailSettingsInput["password"] = password
    ? { action: "replace", value: password }
    : clearPassword
      ? { action: "clear" }
      : { action: "preserve" };
  const dirty = enabled !== email.enabled
    || host !== email.host
    || port !== email.port
    || secure !== email.secure
    || username !== email.username
    || Boolean(password)
    || clearPassword
    || fromAddress !== email.fromAddress
    || fromName !== email.fromName
    || replyTo !== email.replyTo;
  const complete = !enabled || (
    Boolean(host.trim())
    && Boolean(fromAddress.trim())
    && Boolean(fromName.trim())
    && Boolean(username.trim()) === passwordConfigured
  );
  const portValid = Number.isInteger(port) && port >= 1 && port <= 65_535;
  const validationComplete = enabled
    && Boolean(host.trim())
    && portValid
    && Boolean(username.trim()) === passwordConfigured;
  const save = () => updateEmail.mutate({
    enabled,
    fromAddress: fromAddress.trim(),
    fromName: fromName.trim(),
    host: host.trim(),
    password: passwordUpdate,
    port,
    replyTo: replyTo.trim(),
    secure,
    username: username.trim(),
  });
  const testConnection = () => {
    const input: ValidatePlatformEmailSettingsInput = {
      host: host.trim(),
      password: passwordUpdate,
      port,
      secure,
      username: username.trim(),
    };
    validateEmail.mutate(input);
  };

  return (
    <SettingsSection
      title="Email delivery"
      description="SMTP delivery for Project invitations."
      action={<Badge variant="outline" className="border-primary/25 text-link">Database managed</Badge>}
    >
      <div className="flex min-h-16 items-center justify-between gap-4 border-y py-3">
        <span><strong className="block text-sm">Invitation email delivery</strong><span className="mt-0.5 block text-xs text-muted-foreground">Send invitations to people who do not yet have a Relay account.</span></span>
        <Switch checked={enabled} onCheckedChange={(next) => { connectionChanged(); setEnabled(next); }} aria-label="Enable invitation email delivery" />
      </div>
      {email.configurationError ? <p className="mt-5 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{email.configurationError} Replace the SMTP password and save.</p> : null}
      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="email-smtp-host">SMTP host</Label><Input id="email-smtp-host" className="h-11 font-mono text-xs" value={host} onChange={(event) => { connectionChanged(); setHost(event.target.value); }} placeholder="smtp.example.com" /></div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <div className="space-y-2"><Label htmlFor="email-smtp-port">Port</Label><Input id="email-smtp-port" type="number" min={1} max={65535} className="h-11" value={port} aria-invalid={!portValid} onChange={(event) => { connectionChanged(); setPort(Number(event.target.value)); }} />{!portValid ? <p className="text-xs text-destructive" role="alert">Enter a port from 1 to 65,535.</p> : null}</div>
          <label className="flex min-h-11 items-center gap-3 self-end rounded-md border px-3"><Switch checked={secure} onCheckedChange={(next) => { connectionChanged(); setSecure(next); }} aria-label="Use implicit TLS" /><span className="text-xs font-medium">Implicit TLS</span></label>
        </div>
        <div className="space-y-2"><Label htmlFor="email-smtp-username">Username</Label><Input id="email-smtp-username" className="h-11 font-mono text-xs" value={username} onChange={(event) => { connectionChanged(); setUsername(event.target.value); }} placeholder="Optional for an internal relay" /></div>
        <div className="space-y-2">
          <Label htmlFor="email-smtp-password">Password</Label>
          <Input id="email-smtp-password" type="password" autoComplete="new-password" className="h-11 font-mono text-xs" value={password} onChange={(event) => { connectionChanged(); setPassword(event.target.value); if (event.target.value) setClearPassword(false); }} placeholder={email.passwordConfigured ? "Leave blank to keep current password" : "Enter SMTP password"} />
          <label className="flex min-h-9 cursor-pointer items-center gap-3 text-xs text-muted-foreground"><Switch disabled={Boolean(password)} checked={clearPassword} onCheckedChange={(next) => { connectionChanged(); setClearPassword(next); }} aria-label="Clear stored SMTP password" />Clear the stored password on save</label>
        </div>
        <div className="space-y-2"><Label htmlFor="email-from-address">From address</Label><Input id="email-from-address" type="email" className="h-11" value={fromAddress} onChange={(event) => { draftChanged(); setFromAddress(event.target.value); }} placeholder="invites@example.com" /></div>
        <div className="space-y-2"><Label htmlFor="email-from-name">From name</Label><Input id="email-from-name" className="h-11" value={fromName} onChange={(event) => { draftChanged(); setFromName(event.target.value); }} placeholder="TaskLattice Relay" /></div>
        <div className="space-y-2 lg:col-span-2"><Label htmlFor="email-reply-to">Reply-to</Label><Input id="email-reply-to" type="email" className="h-11" value={replyTo} onChange={(event) => { draftChanged(); setReplyTo(event.target.value); }} placeholder="Optional support address" /></div>
      </div>
      <p className="mt-6 border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3 text-xs leading-5 text-amber-900 dark:text-amber-200">The SMTP password is encrypted in the Platform database and is never returned to the browser. There is no deployment-file fallback.</p>
      <div className="mt-7 border-t pt-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold">Test and apply</h3>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Test the SMTP handshake and authentication, then save the validated connection for invitation delivery.</p>
          </div>
          <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
            <Button className="h-11 w-full sm:w-auto" variant="outline" disabled={!validationComplete || validateEmail.isPending || updateEmail.isPending} onClick={testConnection}>
              {validateEmail.isPending ? <Spinner /> : <PlugZap />}
              Test connection
            </Button>
            <Button className="h-11 w-full sm:w-auto" disabled={updateEmail.isPending || validateEmail.isPending || !dirty || !complete || !portValid || (enabled && !validateEmail.isSuccess)} onClick={save}>
              {updateEmail.isPending ? <Spinner /> : <Save />}
              Save email settings
            </Button>
          </div>
        </div>
        {enabled && dirty && !validateEmail.isSuccess ? <p className="mt-3 text-xs text-muted-foreground">A successful connection test is required before enabled email delivery settings can be saved.</p> : null}
        {validateEmail.data ? (
          <div className="mt-4 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200" role="status">
            <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4" />SMTP connection verified</p>
            <p className="mt-1 text-xs leading-5">Connected to {validateEmail.data.host}:{validateEmail.data.port} with {validateEmail.data.secure ? "implicit TLS" : "SMTP negotiation"}. {validateEmail.data.authentication === "authenticated" ? "Authentication succeeded." : "The server does not require configured credentials."}</p>
          </div>
        ) : null}
        {validateEmail.error ? <p className="mt-4 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{validateEmail.error.message}</p> : null}
        {updateEmail.isSuccess ? <p className="mt-4 flex items-center gap-2 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status"><CheckCircle2 className="size-4" />Email delivery settings saved.</p> : null}
        {updateEmail.error ? <p className="mt-4 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{updateEmail.error.message}</p> : null}
      </div>
    </SettingsSection>
  );
}

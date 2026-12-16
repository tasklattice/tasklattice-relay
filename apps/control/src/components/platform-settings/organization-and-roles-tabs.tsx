import { useEffect, useMemo, useState, type FormEvent } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  departmentNameSchema,
  isProjectCapability,
  scopedEntityNameLimits,
  type AuthorizationCapabilityDefinitionView,
  type BuiltinRoleView,
  type PlatformOrganizationView,
} from "@tali/contracts";
import {
  Building2,
  ChevronDown,
  Plus,
  Search,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { PageHeader } from "@/components/layout/page-header";
import { CreateProjectSheet } from "@/components/project/create-project-sheet";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { StatusBadge } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
import { Textarea } from "@/components/ui/textarea";
import {
  groupProjectCapabilities,
  type PermissionGroup,
} from "@/features/account/permission-groups";
import {
  ProjectPermissionGroup,
  ProjectPermissionLegend,
} from "@/features/account/project-permission-group";
import { PlatformPeopleTable } from "@/features/platform/platform-people-table";
import { useControlMutation } from "@/hooks/use-control-mutation";
import { useProject } from "@/hooks/use-project";
import {
  createPlatformDepartment,
  getPlatformOrganization,
  getPlatformPeople,
  getPlatformRoleCatalog,
  platformOrganizationQueryKey,
  platformPeopleQueryKey,
  platformRoleCatalogQueryKey,
  platformSettingsQueryKey,
} from "@/services/platform-settings";

export function DepartmentsSettings() {
  const { user } = useAuth();
  const { refreshProjects } = useProject();
  const queryClient = useQueryClient();
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createDepartmentOpen, setCreateDepartmentOpen] = useState(false);
  const organization = useQuery({ queryKey: platformOrganizationQueryKey, queryFn: getPlatformOrganization });
  const departments = organization.data?.departments ?? [];
  const departmentOptions = useMemo(() => departments.map(({ id, name }) => ({ id, name })), [departments]);
  return (
    <div>
      <div className="border-b pb-6">
        <PageHeader
          title="Departments"
          actions={(
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11" disabled={!departments.some((department) => department.status === "active")} onClick={() => setCreateProjectOpen(true)}>
                <Plus />Create Project
              </Button>
              <Button variant="create" className="h-11" disabled={organization.isPending} onClick={() => setCreateDepartmentOpen(true)}>
                <Plus />Create Department
              </Button>
            </div>
          )}
        />
      </div>
      {organization.isPending ? (
        <div className="grid min-h-64 place-items-center"><Spinner /></div>
      ) : organization.error ? (
        <div className="m-5 border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive" role="alert">
          {organization.error.message}
        </div>
      ) : departments.length ? (
        <div className="divide-y border-b">
          {departments.map((department) => <DepartmentRow key={department.id} department={department} />)}
        </div>
      ) : (
        <div className="grid min-h-64 place-items-center p-8 text-center">
          <div>
            <Building2 className="mx-auto size-7 text-muted-foreground" />
            <h3 className="mt-3 text-sm font-semibold">No Departments</h3>
            <p className="mt-1 text-xs text-muted-foreground">Create the first Department and assign its administrator.</p>
            <Button variant="create" className="mt-5" onClick={() => setCreateDepartmentOpen(true)}>
              <Plus />Create Department
            </Button>
          </div>
        </div>
      )}
      <CreateDepartmentSheet
        key={String(createDepartmentOpen)}
        open={createDepartmentOpen}
        people={organization.data?.people ?? []}
        onOpenChange={setCreateDepartmentOpen}
      />
      <CreateProjectSheet
        authority="platform"
        departmentOptions={departmentOptions}
        open={createProjectOpen}
        onOpenChange={setCreateProjectOpen}
        user={user}
        onCreated={async () => {
          await Promise.all([
            refreshProjects(),
            queryClient.invalidateQueries({ queryKey: platformOrganizationQueryKey }),
            queryClient.invalidateQueries({ queryKey: platformSettingsQueryKey }),
          ]);
        }}
      />
    </div>
  );
}

function DepartmentRow({ department }: { department: PlatformOrganizationView["departments"][number] }) {
  const administrators = department.members.filter((member) => member.role === "administrator");
  return (
    <div className="grid min-h-24 gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(12rem,1fr)_8rem_8rem] lg:items-center lg:px-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm">{department.name}</strong>
          <code className="text-[11px] text-muted-foreground">{department.id}</code>
          <StatusBadge label={department.status === "active" ? "Active" : "Inactive"} tone={department.status === "active" ? "info" : "neutral"} />
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">{department.description || "No Department description."}</p>
      </div>
      <div className="min-w-0">
        <span className="block text-[11px] text-muted-foreground">Department Administrator</span>
        <span className="mt-1 block truncate text-xs font-medium">{administrators.map((person) => person.displayName).join(", ") || "Unassigned"}</span>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:contents">
        <div>
          <span className="block text-[11px] text-muted-foreground">Projects</span>
          <strong className="mt-1 block font-mono text-sm">{department.projects.length}</strong>
        </div>
        <div>
          <span className="block text-[11px] text-muted-foreground">People</span>
          <strong className="mt-1 block font-mono text-sm">{department.members.length}</strong>
        </div>
      </div>
    </div>
  );
}

export function PeopleSettings() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [searchInput]);
  const people = useQuery({
    queryKey: [
      ...platformPeopleQueryKey,
      { departmentId, page, pageSize, projectId, search },
    ],
    queryFn: () => getPlatformPeople({
      departmentId: departmentId || undefined,
      page,
      pageSize,
      projectId: projectId || undefined,
      search,
    }),
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (people.data && people.data.pagination.page !== page) {
      setPage(people.data.pagination.page);
    }
  }, [page, people.data]);
  const projectOptions = (people.data?.filters.projects ?? []).filter(
    (project) => !departmentId || project.departmentId === departmentId,
  );
  const filtersActive = Boolean(searchInput || departmentId || projectId);
  const changeDepartment = (value: string) => {
    const nextDepartmentId = value === "all-departments" ? "" : value;
    setDepartmentId(nextDepartmentId);
    if (
      projectId
      && !people.data?.filters.projects.some((project) =>
        project.id === projectId
        && (!nextDepartmentId || project.departmentId === nextDepartmentId),
      )
    ) {
      setProjectId("");
    }
    setPage(1);
  };
  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setDepartmentId("");
    setProjectId("");
    setPage(1);
  };
  return (
    <div>
      <div className="border-b pb-6"><PageHeader title="People" description="People and their access across Platform, Departments, and Projects." /></div>
      <div className="grid gap-3 border-b px-5 py-4 md:grid-cols-2 xl:grid-cols-[minmax(18rem,1fr)_15rem_17rem_auto] lg:px-6">
        <div className="relative min-w-0">
          <Label htmlFor="people-search" className="sr-only">Search people</Label>
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />
          <Input
            id="people-search"
            className="h-11 pl-9"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search name, username, or email…"
          />
        </div>
        <Select
          value={departmentId || "all-departments"}
          onValueChange={changeDepartment}
        >
          <SelectTrigger className="h-11 w-full" aria-label="Filter by Department">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-departments">All Departments</SelectItem>
            {people.data?.filters.departments.map((department) => (
              <SelectItem key={department.id} value={department.id}>{department.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={projectId || "all-projects"}
          onValueChange={(value) => {
            setProjectId(value === "all-projects" ? "" : value);
            setPage(1);
          }}
        >
          <SelectTrigger className="h-11 w-full" aria-label="Filter by Project">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-projects">All Projects</SelectItem>
            {projectOptions.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name} · {project.departmentName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={!filtersActive}
          onClick={clearFilters}
        >
          Clear filters
        </Button>
      </div>
      {people.isPending ? (
        <div className="grid min-h-64 place-items-center"><Spinner /></div>
      ) : people.error ? (
        <div className="m-5 flex min-h-24 items-center justify-between gap-4 border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive" role="alert">
          <span>{people.error.message}</span>
          <Button type="button" variant="outline" onClick={() => people.refetch()}>
            Retry
          </Button>
        </div>
      ) : people.data ? (
        <PlatformPeopleTable
          isFetching={people.isFetching}
          onPageChange={setPage}
          onPageSizeChange={(nextPageSize) => {
            setPageSize(nextPageSize);
            setPage(1);
          }}
          page={people.data.pagination.page}
          pageSize={people.data.pagination.pageSize}
          people={people.data.data}
          total={people.data.pagination.total}
          totalPages={people.data.pagination.totalPages}
        />
      ) : null}
    </div>
  );
}

export function RolePresetsSettings() {
  const roleCatalog = useQuery({
    queryKey: platformRoleCatalogQueryKey,
    queryFn: getPlatformRoleCatalog,
  });
  const administrationRoles = roleCatalog.data?.roles.filter(
    ({ family }) => family === "ADMINISTRATION",
  ) ?? [];
  const projectBusinessRoles = roleCatalog.data?.roles.filter(
    ({ family }) => family === "PROJECT_BUSINESS",
  ) ?? [];
  return (
    <section aria-label="Roles and Capabilities">
      <div className="border-b pb-6">
        <PageHeader
          title="Roles & Capabilities"
          description="Administration roles are scoped separately. Business roles apply within a Project."
          actions={roleCatalog.data ? (
            <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
              <Badge variant="outline" className="font-mono">
                {roleCatalog.data.roles.length} built-in Roles
              </Badge>
              <Badge variant="outline" className="font-mono">
                Catalog revision {roleCatalog.data.revision}
              </Badge>
            </div>
          ) : null}
        />
      </div>
      {roleCatalog.isPending ? (
        <div className="grid min-h-40 place-items-center"><Spinner /></div>
      ) : roleCatalog.error ? (
        <div className="m-5 border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive" role="alert">
          {roleCatalog.error.message}
        </div>
      ) : roleCatalog.data?.roles.length ? (
        <div>
          <RoleCatalogGroup
            capabilities={roleCatalog.data.capabilities}
            description="System administration authority at three explicit, non-inheriting scopes."
            roles={administrationRoles}
            title="Administration"
          />
          <RoleCatalogGroup
            capabilities={roleCatalog.data.capabilities}
            description="Human work performed inside a Project after explicit Project membership is established."
            roles={projectBusinessRoles}
            title="Project business roles"
          />
        </div>
      ) : (
        <div className="grid min-h-40 place-items-center p-8 text-center">
          <div>
            <Shield className="mx-auto size-7 text-muted-foreground" />
            <h3 className="mt-3 text-sm font-semibold">No built-in Roles</h3>
            <p className="mt-1 text-xs text-muted-foreground">The persisted Role catalog is empty.</p>
          </div>
        </div>
      )}
    </section>
  );
}

function RoleCatalogGroup({
  capabilities,
  description,
  roles,
  title,
}: {
  capabilities: readonly AuthorizationCapabilityDefinitionView[];
  description: string;
  roles: readonly BuiltinRoleView[];
  title: string;
}) {
  return (
    <section aria-label={title} className="border-b">
      <div className="border-b bg-muted/15 px-5 py-4 lg:px-6">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
      </div>
      <div className="divide-y">
        {roles.map((role) => (
          <RoleCatalogRow key={role.id} capabilities={capabilities} role={role} />
        ))}
      </div>
    </section>
  );
}

function scopedCapabilityGroups(
  role: BuiltinRoleView,
  definitions: readonly AuthorizationCapabilityDefinitionView[],
): PermissionGroup[] {
  const available = definitions.filter(({ scope }) => scope === role.scope);
  const effective = new Set(role.capabilities);
  if (role.scope === "PROJECT") {
    const groups = groupProjectCapabilities(
      role.capabilities.filter(isProjectCapability),
    );
    const grouped = new Set(groups.flatMap(({ items }) =>
      items.map(({ capability }) => capability),
    ));
    const systemOnly = available.filter(({ id }) => !grouped.has(id));
    if (systemOnly.length) {
      groups.push({
        id: "project-system-only",
        title: "System-only Project operations",
        description: "Registered Project capabilities intentionally excluded from every human Role.",
        items: systemOnly.map(({ id }) => ({ capability: id, enabled: effective.has(id) })),
      });
    }
    return groups;
  }

  const groupDefinitions = role.scope === "PLATFORM"
    ? [
        {
          id: "platform-core",
          title: "Platform governance",
          description: "Platform visibility, settings, organization, people, and Role catalog access.",
          prefixes: [
            "CAP_PLATFORM_VIEW",
            "CAP_PLATFORM_SETTINGS_",
            "CAP_PLATFORM_DEPARTMENT_",
            "CAP_PLATFORM_PROJECT_",
            "CAP_PLATFORM_PEOPLE_",
            "CAP_PLATFORM_ROLE_",
          ],
        },
        {
          id: "platform-runtime",
          title: "Runtime & Sandbox",
          description: "Global Runtime images, Sandbox defaults, and lifecycle policy.",
          prefixes: ["CAP_PLATFORM_RUNTIME_", "CAP_PLATFORM_SANDBOX_"],
        },
        {
          id: "platform-integrations",
          title: "Integrations",
          description: "Provider admission, SSO, and email delivery configuration.",
          prefixes: [
            "CAP_PLATFORM_PROVIDER_",
            "CAP_PLATFORM_SECURITY_",
            "CAP_PLATFORM_EMAIL_",
          ],
        },
      ]
    : [
        {
          id: "department-core",
          title: "Department governance",
          description: "Department visibility and settings.",
          prefixes: ["CAP_DEPARTMENT_VIEW", "CAP_DEPARTMENT_SETTINGS_"],
        },
        {
          id: "department-people",
          title: "People & membership",
          description: "Department membership, invitations, and administrator assignment.",
          prefixes: ["CAP_DEPARTMENT_MEMBER_"],
        },
        {
          id: "department-projects",
          title: "Projects & quota",
          description: "Department Project portfolio and Department-level quota boundaries.",
          prefixes: ["CAP_DEPARTMENT_PROJECT_", "CAP_DEPARTMENT_QUOTA_"],
        },
      ];

  return groupDefinitions.map((group) => ({
    ...group,
    items: available
      .filter(({ id }) => group.prefixes.some((prefix) => id.startsWith(prefix)))
      .map(({ id }) => ({ capability: id, enabled: effective.has(id) })),
  })).filter(({ items }) => items.length > 0);
}

function RoleCatalogRow({
  capabilities,
  role,
}: {
  capabilities: readonly AuthorizationCapabilityDefinitionView[];
  role: BuiltinRoleView;
}) {
  const groups = scopedCapabilityGroups(role, capabilities);
  const totalCapabilities = groups.reduce((total, group) => total + group.items.length, 0);
  const enabledCapabilities = groups.reduce(
    (total, group) => total + group.items.filter((item) => item.enabled).length,
    0,
  );
  return (
    <Collapsible className="group/role-preset">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="grid min-h-24 w-full grid-cols-[minmax(0,1fr)_auto] gap-3 px-5 py-4 text-left outline-none transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/35 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center md:gap-4 lg:px-6"
        >
          <span className="col-span-2 flex min-w-0 items-start gap-3 md:col-span-1">
            <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-md border bg-muted/25 text-muted-foreground">
              <ShieldCheck className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">{role.name}</strong>
                <code className="text-[11px] text-muted-foreground">{role.id}</code>
              </span>
              <span className="mt-1 block max-w-3xl text-xs leading-5 text-muted-foreground">{role.description}</span>
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-2 md:justify-end">
            <Badge variant="outline" className="font-mono">{role.scope}</Badge>
            <Badge variant="secondary" className="font-mono tabular-nums">{enabledCapabilities}/{totalCapabilities} CAPs enabled</Badge>
            <Badge variant="outline">Built-in</Badge>
            <Badge variant="outline">Read-only</Badge>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/role-preset:rotate-180" />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="border-t bg-muted/10 px-5 py-5 lg:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="mr-1 font-medium">Grant relations</span>
              {role.relations.length
                ? role.relations.map((relation) => (
                    <Badge key={relation} variant="outline" className="font-mono text-[10px] text-muted-foreground">{relation}</Badge>
                  ))
                : <span className="text-muted-foreground">Not qualified by a Project resource relation.</span>}
            </div>
            <ProjectPermissionLegend />
          </div>
          <div className="mt-4 space-y-2">
            {groups.map((group, index) => (
              <ProjectPermissionGroup
                key={group.id}
                defaultOpen={index === 0}
                description={group.description}
                items={group.items}
                title={group.title}
              />
            ))}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function CreateDepartmentSheet({
  onOpenChange,
  open,
  people,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  people: PlatformOrganizationView["people"];
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [administratorUserId, setAdministratorUserId] = useState("");
  const resetFields = () => {
    setName("");
    setDescription("");
    setAdministratorUserId("");
  };
  const create = useControlMutation({
    mutationFn: createPlatformDepartment,
    invalidateKeys: [platformOrganizationQueryKey, platformSettingsQueryKey],
    onSuccess: () => {
      resetFields();
      onOpenChange(false);
    },
  });
  const activePeople = people.filter((person) => person.status === "active");
  const validatedName = departmentNameSchema.safeParse(name);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    create.mutate({
      name: name.trim(),
      description: description.trim() || null,
      administratorUserId,
    });
  };
  const close = () => {
    if (create.isPending) return;
    resetFields();
    create.reset();
    onOpenChange(false);
  };
  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else close();
      }}
      eyebrow="Department"
      title="New Department"
      description="Create a durable organization boundary and assign the person accountable for Department administration."
      width="md"
      footer={(
        <>
          <Button type="button" variant="outline" disabled={create.isPending} onClick={close}>Cancel</Button>
          <Button variant="create" type="submit" form="create-department-form" disabled={create.isPending || !validatedName.success || !administratorUserId}>
            {create.isPending ? <Spinner /> : <Plus />}Create Department
          </Button>
        </>
      )}
    >
      <form id="create-department-form" onSubmit={submit} className="space-y-7">
        <div className="space-y-2">
          <Label htmlFor="department-name" required>Department name</Label>
          <Input
            id="department-name"
            autoFocus
            required
            value={name}
            maxLength={scopedEntityNameLimits.max}
            aria-invalid={Boolean(name) && !validatedName.success}
            onChange={(event) => { setName(event.target.value); create.reset(); }}
            placeholder="Research & Development"
          />
          <p className="text-xs leading-5 text-muted-foreground">{scopedEntityNameLimits.min}–{scopedEntityNameLimits.max} characters. Slashes, backslashes, and control characters are not allowed.</p>
          {name && !validatedName.success ? <p className="text-xs text-destructive" role="alert">{validatedName.error.issues[0]?.message}</p> : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="department-description">Description</Label>
          <Textarea id="department-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What this Department owns…" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="department-administrator" required>Initial Department Administrator</Label>
          <Select value={administratorUserId} onValueChange={setAdministratorUserId} required>
            <SelectTrigger id="department-administrator" size="lg" className="w-full"><SelectValue placeholder="Select an active person" /></SelectTrigger>
            <SelectContent>{activePeople.map((person) => <SelectItem key={person.id} value={person.id}>{person.displayName} · {person.email}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs leading-5 text-muted-foreground">This assignment does not grant Platform Administrator or Project Administrator access.</p>
        </div>
        {create.error ? <p className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{create.error.message}</p> : null}
      </form>
    </EntitySheet>
  );
}

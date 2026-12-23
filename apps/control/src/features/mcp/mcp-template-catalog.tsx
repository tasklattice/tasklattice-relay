import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  selfHostedMcpPresets,
  type McpRegistryServer,
  type McpRegistryServerResponse,
  type SelfHostedMcpPresetDefinition,
} from "@tali/contracts";
import {
  ArrowRight,
  Container,
  Globe,
  Layers,
  RefreshCw,
  Search,
  ServerCog,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { McpBrandIcon, resolveMcpRegistryBrand } from "./mcp-brand-icon";

type RegistrySourceMode = "self_hosted" | "builtin" | "external";

interface RelayMeta {
  category?: string;
}

function readRelayMeta(server: McpRegistryServer): RelayMeta {
  const raw = (server._meta as Record<string, unknown> | undefined)?.["io.tasklattice/relay"];
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as RelayMeta) : {};
}

function serverCategory(server: McpRegistryServer): string {
  return readRelayMeta(server).category?.trim() || "Registry";
}

function transportLabel(server: McpRegistryServer): string {
  const remote = server.remotes?.[0];
  if (remote) return remote.type === "sse" ? "SSE" : "Streamable HTTP";
  const pkg = server.packages?.[0];
  if (pkg) return `${pkg.transport.type} · ${pkg.registryType}`;
  return "MCP";
}

export function McpTemplateCatalog({
  category: controlledCategory,
  onCategoryChange,
  onCustom,
  onSelect,
  onSelectSelfHosted,
  servers: builtInServers,
}: {
  category?: string;
  onCategoryChange?: (category: string) => void;
  onCustom: () => void;
  onSelect: (server: McpRegistryServer) => void;
  onSelectSelfHosted: (preset: SelfHostedMcpPresetDefinition) => void;
  servers: McpRegistryServerResponse[];
}) {
  const [sourceMode, setSourceMode] = useState<RegistrySourceMode>("self_hosted");
  const [internalCategory, setInternalCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [registryUrl, setRegistryUrl] = useState("");
  const [loadedExternal, setLoadedExternal] = useState<{
    url: string;
    servers: McpRegistryServerResponse[];
  } | null>(null);

  const selectCategory = (next: string) => {
    setInternalCategory(next);
    onCategoryChange?.(next);
  };

  const loadRegistry = useMutation({
    mutationFn: (url: string) => api.discoverExternalMcpRegistry({ registryUrl: url, limit: 100 }),
    onSuccess: (response, url) => {
      setLoadedExternal({ url, servers: response.servers });
      setSearch("");
      selectCategory("All");
    },
  });

  const switchSource = (mode: RegistrySourceMode) => {
    setSourceMode(mode);
    setSearch("");
    selectCategory("All");
  };

  const activeEntries = sourceMode === "builtin"
    ? builtInServers
    : (loadedExternal?.servers ?? []);

  const categories = ["All", ...new Set(activeEntries.map((entry) => serverCategory(entry.server)))];
  const rawCategory = controlledCategory ?? internalCategory;
  const category = categories.includes(rawCategory) ? rawCategory : "All";

  const filteredSelfHosted = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return selfHostedMcpPresets;
    return selfHostedMcpPresets.filter((preset) =>
      `${preset.name} ${preset.defaultServerName} ${preset.description} ${preset.defaultImage}`.toLowerCase().includes(query),
    );
  }, [search]);

  const grouped = useMemo(() => {
    const query = search.trim().toLowerCase();
    const visible = activeEntries.filter(({ server }) =>
      (category === "All" || serverCategory(server) === category)
      && (!query || `${server.name} ${server.title ?? ""} ${server.description}`.toLowerCase().includes(query)));
    const groups = new Map<string, McpRegistryServerResponse[]>();
    for (const entry of visible) {
      const group = serverCategory(entry.server);
      groups.set(group, [...(groups.get(group) ?? []), entry]);
    }
    return [...groups.entries()];
  }, [activeEntries, category, search]);

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-md border bg-background p-0.5 text-xs">
            <button
              type="button"
              aria-pressed={sourceMode === "self_hosted"}
              onClick={() => switchSource("self_hosted")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-sm px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
                sourceMode === "self_hosted"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Container className="size-3.5" />
              Self-Hosted
              <span className="tabular-nums opacity-75">({selfHostedMcpPresets.length})</span>
            </button>
            <button
              type="button"
              aria-pressed={sourceMode === "builtin"}
              onClick={() => switchSource("builtin")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-sm px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
                sourceMode === "builtin"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Layers className="size-3.5" />
              Built-in Remote
              <span className="tabular-nums opacity-75">({builtInServers.length})</span>
            </button>
            <button
              type="button"
              aria-pressed={sourceMode === "external"}
              onClick={() => switchSource("external")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-sm px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
                sourceMode === "external"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Globe className="size-3.5" />
              External Registry (v0.1)
              {loadedExternal ? (
                <span className="tabular-nums opacity-75">({loadedExternal.servers.length})</span>
              ) : null}
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={onCustom}
          >
            <ServerCog className="size-3.5" />
            Custom URL
          </Button>
        </div>

        {sourceMode === "external" ? (
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = registryUrl.trim();
              if (trimmed) loadRegistry.mutate(trimmed);
            }}
          >
            <InputGroup className="h-9 flex-1 rounded-md bg-background">
              <InputGroupAddon><Globe className="size-3.5" /></InputGroupAddon>
              <InputGroupInput
                className="font-mono text-xs"
                value={registryUrl}
                onChange={(event) => setRegistryUrl(event.target.value)}
                placeholder="https://mcp-registry.internal/v0.1/servers"
              />
            </InputGroup>
            <Button
              type="submit"
              size="sm"
              variant="create"
              className="h-9 shrink-0"
              disabled={loadRegistry.isPending || !registryUrl.trim()}
            >
              {loadRegistry.isPending ? <Spinner /> : <RefreshCw className="size-3.5" />}
              {loadedExternal ? "Reload" : "Load Registry"}
            </Button>
          </form>
        ) : null}

        {sourceMode === "external" && loadRegistry.error ? (
          <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {loadRegistry.error.message}
          </p>
        ) : null}

        {sourceMode === "external" && loadedExternal ? (
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate font-mono">{loadedExternal.url}</span>
            <Badge variant="secondary" className="shrink-0 font-mono text-[10px] tabular-nums">
              {loadedExternal.servers.length} loaded
            </Badge>
          </div>
        ) : null}
      </div>

      {sourceMode === "self_hosted" ? (
        <div className="space-y-4">
          <InputGroup className="h-9 rounded-md">
            <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search self-hosted MCP workloads…"
            />
          </InputGroup>
          <div className="grid gap-3 sm:grid-cols-2">
            {filteredSelfHosted.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectSelfHosted(preset)}
                className={cn(
                  "group relative flex min-h-34 items-start gap-4 overflow-hidden rounded-lg border bg-card p-4 text-left shadow-xs transition-[border-color,background-color,box-shadow] duration-200",
                  "hover:border-primary/30 hover:bg-accent/30",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                )}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-md border bg-background shadow-xs">
                  <McpBrandIcon brand={preset.brand} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col self-stretch">
                  <span className="flex items-center gap-2">
                    <strong className="truncate text-sm leading-5">{preset.name}</strong>
                    <Badge variant="secondary" className="shrink-0 text-[10px]">Kubernetes</Badge>
                  </span>
                  {preset.defaultImage ? (
                    <span className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                      {preset.defaultImage}
                    </span>
                  ) : null}
                  <span className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                    {preset.description}
                  </span>
                  <span className="mt-auto flex items-center justify-between gap-3 pt-2.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    <span>Project Namespace Pod</span>
                    <span className="flex items-center gap-1 text-foreground/70 transition-colors group-hover:text-link">
                      Deploy <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : sourceMode === "external" && !loadedExternal ? (
        <div className="rounded-lg border border-dashed px-6 py-12 text-center">
          <Globe className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium text-foreground">
            Load an MCP Registry v0.1 endpoint
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <InputGroup className="h-9 flex-1 rounded-md">
              <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
              <InputGroupInput
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={`Search ${activeEntries.length} remote servers…`}
              />
            </InputGroup>
            <div className="flex flex-wrap gap-1.5" aria-label="MCP categories">
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => selectCategory(item)}
                  aria-pressed={item === category}
                  className={cn(
                    "flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
                    item === category
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background hover:border-foreground/20 hover:bg-muted/70",
                  )}
                >
                  {item}
                  <span className={cn(
                    "tabular-nums opacity-65",
                    item === category ? "text-primary-foreground" : "text-muted-foreground",
                  )}>
                    {item === "All"
                      ? activeEntries.length
                      : activeEntries.filter((entry) => serverCategory(entry.server) === item).length}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            {grouped.map(([group, items]) => (
              <section key={group}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{group}</p>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{items.length}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {items.map(({ server }) => (
                    <button
                      key={`${server.name}@${server.version}`}
                      type="button"
                      onClick={() => onSelect(server)}
                      className={cn(
                        "group relative flex min-h-32 items-start gap-4 overflow-hidden rounded-lg border bg-card p-4 text-left shadow-xs transition-[border-color,background-color,box-shadow] duration-200",
                        "hover:border-primary/30 hover:bg-accent/30",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      )}
                    >
                      <span className="grid size-11 shrink-0 place-items-center rounded-md border bg-background shadow-xs">
                        <McpBrandIcon brand={resolveMcpRegistryBrand(server)} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col self-stretch">
                        <strong className="truncate text-sm leading-5">{server.title ?? server.name}</strong>
                        <span className="truncate font-mono text-[10px] text-muted-foreground">
                          {server.name} · v{server.version}
                        </span>
                        <span className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{server.description}</span>
                        <span className="mt-auto flex items-center justify-between gap-3 pt-2.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          <span>{transportLabel(server)}</span>
                          <span className="flex items-center gap-1 text-foreground/70 transition-colors group-hover:text-link">
                            Configure <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {!grouped.length ? (
              <div className="rounded-lg border border-dashed px-5 py-12 text-center text-sm text-muted-foreground">
                No MCP Registry entry matches this filter.
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

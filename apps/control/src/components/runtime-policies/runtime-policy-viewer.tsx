import { useMemo, useState, type ReactNode } from "react";
import { parse } from "yaml";
import {
  Check,
  Copy,
  Cpu,
  FolderLock,
  FolderOpen,
  Globe,
  KeyRound,
  Lock,
  LockKeyhole,
  RefreshCw,
  Shield,
  Terminal,
} from "lucide-react";
import { StatusBadge } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

interface ParsedEndpoint {
  host: string;
  port?: number | string;
  protocol?: string;
  enforcement?: string;
  access?: string;
}

interface ParsedNetworkPolicy {
  key: string;
  name: string;
  endpoints: ParsedEndpoint[];
  binaries: string[];
}

interface ParsedProviderCredentialBinding {
  source: string;
  target: string;
  mode: string;
}

interface ParsedOpenShellPolicy {
  version?: string | number;
  filesystem: {
    includeWorkdir?: boolean;
    readOnly: string[];
    readWrite: string[];
  };
  landlockCompatibility?: string;
  process: {
    runAsUser?: string;
    runAsGroup?: string;
  };
  networkPolicies: ParsedNetworkPolicy[];
  providerBindings: ParsedProviderCredentialBinding[];
  inferenceRouting?: string;
  extraTopLevelKeys: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function parseOpenShellPolicy(policyYaml: string): ParsedOpenShellPolicy | null {
  try {
    const doc = parse(policyYaml);
    if (!isRecord(doc)) return null;

    const fs = isRecord(doc.filesystem_policy) ? doc.filesystem_policy : {};
    const landlock = isRecord(doc.landlock) ? doc.landlock : {};
    const proc = isRecord(doc.process) ? doc.process : {};
    const rawNetwork = isRecord(doc.network_policies) ? doc.network_policies : {};
    const rawInference = isRecord(doc.inference) ? doc.inference : {};

    const networkPolicies: ParsedNetworkPolicy[] = Object.entries(rawNetwork).map(
      ([key, value]) => {
        const entry = isRecord(value) ? value : {};
        const rawEndpoints = Array.isArray(entry.endpoints) ? entry.endpoints : [];
        const endpoints: ParsedEndpoint[] = rawEndpoints
          .filter(isRecord)
          .map((ep) => ({
            host: typeof ep.host === "string" ? ep.host : "*",
            ...(ep.port !== undefined ? { port: ep.port as number | string } : {}),
            ...(typeof ep.protocol === "string" ? { protocol: ep.protocol } : {}),
            ...(typeof ep.enforcement === "string" ? { enforcement: ep.enforcement } : {}),
            ...(typeof ep.access === "string" ? { access: ep.access } : {}),
          }));
        const rawBinaries = Array.isArray(entry.binaries) ? entry.binaries : [];
        const binaries = rawBinaries
          .map((bin) => (isRecord(bin) && typeof bin.path === "string" ? bin.path : typeof bin === "string" ? bin : null))
          .filter((item): item is string => Boolean(item));

        return {
          key,
          name: typeof entry.name === "string" && entry.name ? entry.name : key,
          endpoints,
          binaries,
        };
      },
    );

    const providerBindings: ParsedProviderCredentialBinding[] = [];
    if (isRecord(doc.providers)) {
      for (const [providerName, cfg] of Object.entries(doc.providers)) {
        providerBindings.push({
          source: providerName,
          target: isRecord(cfg) && typeof cfg.endpoint === "string" ? cfg.endpoint : "Attached provider",
          mode: "Proxy substitution",
        });
      }
    }

    const inferenceRouting =
      typeof rawInference.routing === "string"
        ? rawInference.routing
        : typeof rawInference.provider === "string"
          ? rawInference.provider
          : undefined;

    const knownKeys = new Set([
      "version",
      "filesystem_policy",
      "landlock",
      "process",
      "network_policies",
      "inference",
      "providers",
    ]);
    const extraTopLevelKeys = Object.keys(doc).filter((key) => !knownKeys.has(key));

    return {
      ...(typeof doc.version === "number" || typeof doc.version === "string"
        ? { version: doc.version }
        : {}),
      filesystem: {
        ...(typeof fs.include_workdir === "boolean"
          ? { includeWorkdir: fs.include_workdir }
          : {}),
        readOnly: stringList(fs.read_only),
        readWrite: stringList(fs.read_write),
      },
      ...(typeof landlock.compatibility === "string"
        ? { landlockCompatibility: landlock.compatibility }
        : {}),
      process: {
        ...(proc.run_as_user !== undefined ? { runAsUser: String(proc.run_as_user) } : {}),
        ...(proc.run_as_group !== undefined ? { runAsGroup: String(proc.run_as_group) } : {}),
      },
      networkPolicies,
      providerBindings,
      ...(inferenceRouting ? { inferenceRouting } : {}),
      extraTopLevelKeys,
    };
  } catch {
    return null;
  }
}

function YamlHighlightedLine({ line }: { line: string }) {
  if (!line.trim()) return <span>&nbsp;</span>;

  const commentOnly = line.match(/^(\s*)(#.*)$/);
  if (commentOnly) {
    return (
      <>
        <span>{commentOnly[1]}</span>
        <span className="italic text-muted-foreground/80">{commentOnly[2]}</span>
      </>
    );
  }

  const keyValue = line.match(/^(\s*)(-\s+)?([A-Za-z0-9_.-]+)(:)(\s*)(.*)$/);
  if (keyValue) {
    const [, indent, dash, key, colon, space, rest] = keyValue;
    return (
      <>
        <span>{indent}</span>
        {dash ? <span className="text-muted-foreground">{dash}</span> : null}
        <span className="font-medium text-sky-700 dark:text-sky-300">{key}</span>
        <span className="text-muted-foreground">{colon}</span>
        <span>{space}</span>
        {rest ? <YamlValueToken raw={rest} /> : null}
      </>
    );
  }

  const listItem = line.match(/^(\s*)(-\s+)(.*)$/);
  if (listItem) {
    const [, indent, dash, rest = ""] = listItem;
    return (
      <>
        <span>{indent}</span>
        <span className="text-muted-foreground">{dash}</span>
        <YamlValueToken raw={rest} />
      </>
    );
  }

  return <span className="text-foreground">{line}</span>;
}

function YamlValueToken({ raw }: { raw: string }) {
  const commentIdx = !raw.startsWith('"') && !raw.startsWith("'")
    ? raw.indexOf(" #")
    : -1;
  const value = commentIdx >= 0 ? raw.slice(0, commentIdx) : raw;
  const comment = commentIdx >= 0 ? raw.slice(commentIdx) : "";

  let valueClass = "text-emerald-700 dark:text-emerald-300";
  if (/^(true|false|null|~)$/i.test(value)) {
    valueClass = "font-medium text-violet-700 dark:text-violet-300";
  } else if (/^-?\d+(\.\d+)?$/.test(value)) {
    valueClass = "text-amber-700 dark:text-amber-300";
  } else if (value === "{}" || value === "[]") {
    valueClass = "text-muted-foreground";
  }

  return (
    <>
      <span className={valueClass}>{value}</span>
      {comment ? (
        <span className="italic text-muted-foreground/80">{comment}</span>
      ) : null}
    </>
  );
}

export function RuntimePolicyYamlCode({ policyYaml }: { policyYaml: string }) {
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => policyYaml.replace(/\n$/, "").split("\n"), [policyYaml]);

  const copyYaml = () => {
    void navigator.clipboard?.writeText(policyYaml);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="overflow-hidden rounded-md border bg-muted/25">
      <div className="flex items-center justify-between border-b bg-muted/35 px-3 py-2">
        <span className="font-mono text-[11px] text-muted-foreground">
          OpenShell Policy YAML · {lines.length} lines
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={copyYaml}
        >
          {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div className="max-h-[460px] overflow-auto py-3 font-mono text-xs leading-5">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, index) => (
              <tr key={index} className="hover:bg-muted/40">
                <td className="w-10 select-none pl-3 pr-3 text-right align-top text-[11px] tabular-nums text-muted-foreground/60">
                  {index + 1}
                </td>
                <td className="whitespace-pre pr-4 align-top">
                  <YamlHighlightedLine line={line} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SecurityLayerBlock({
  children,
  enforcementPoint,
  headerExtra,
  icon,
  protects,
  runtimeChangeable,
  title,
}: {
  children: ReactNode;
  enforcementPoint: string;
  headerExtra?: ReactNode;
  icon: ReactNode;
  protects: string;
  runtimeChangeable: boolean;
  title: string;
}) {
  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/25 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          {icon}
          <span>{title}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {headerExtra}
          {runtimeChangeable ? (
            <Badge
              variant="outline"
              className="h-5 gap-1 border-success-border bg-success-surface px-1.5 text-[10px] font-medium text-success"
            >
              <RefreshCw className="size-2.5" />
              Runtime-updatable
            </Badge>
          ) : (
            <Badge
              variant="secondary"
              className="h-5 gap-1 px-1.5 text-[10px] font-normal text-muted-foreground"
            >
              <Lock className="size-2.5" />
              Static · re-create sandbox
            </Badge>
          )}
        </div>
      </div>
      <div className="grid gap-2 border-b bg-muted/10 px-3.5 py-2 text-[11px] sm:grid-cols-2">
        <div>
          <span className="text-muted-foreground">Protects: </span>
          <span className="text-foreground">{protects}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Enforcement: </span>
          <span className="font-mono text-foreground">{enforcementPoint}</span>
        </div>
      </div>
      <div className="p-3.5">{children}</div>
    </section>
  );
}

export function RuntimePolicyViewer({
  policyYaml,
  view,
  onViewChange,
}: {
  policyYaml: string;
  view: "visual" | "yaml";
  onViewChange: (view: "visual" | "yaml") => void;
}) {
  const parsed = useMemo(() => parseOpenShellPolicy(policyYaml), [policyYaml]);

  return (
    <Tabs
      value={parsed ? view : "yaml"}
      onValueChange={(next) => onViewChange(next as "visual" | "yaml")}
    >
      <div className="flex items-center justify-between gap-3">
        <TabsList className="h-9">
          <TabsTrigger value="visual" disabled={!parsed} className="text-xs">
            4-Layer View
          </TabsTrigger>
          <TabsTrigger value="yaml" className="text-xs">
            YAML
          </TabsTrigger>
        </TabsList>
        {parsed?.version !== undefined ? (
          <span className="font-mono text-xs text-muted-foreground">
            OpenShell schema v{parsed.version}
          </span>
        ) : null}
      </div>

      {parsed ? (
        <TabsContent value="visual" className="mt-4 space-y-4">
          {/* Layer 1: Network */}
          <SecurityLayerBlock
            icon={<Globe className="size-3.5 text-sky-600 dark:text-sky-400" />}
            title="Network"
            protects="Unauthorized outbound connections and data exfiltration."
            enforcementPoint="CONNECT proxy + OPA policy engine"
            runtimeChangeable
            headerExtra={(
              <Badge variant="secondary" className="h-5 font-mono text-[10px] tabular-nums">
                {parsed.networkPolicies.length === 0
                  ? "Default deny"
                  : `${parsed.networkPolicies.length} ${parsed.networkPolicies.length === 1 ? "rule" : "rules"}`}
              </Badge>
            )}
          >
            {parsed.networkPolicies.length === 0 ? (
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                <LockKeyhole className="size-4 shrink-0 text-muted-foreground" />
                <span>
                  No external network destinations declared. Only managed inference and internal Relay bridge traffic are permitted.
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                {parsed.networkPolicies.map((rule) => (
                  <div
                    key={rule.key}
                    className="space-y-2.5 rounded-md border bg-muted/15 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {rule.name}
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {rule.endpoints.length} endpoint{rule.endpoints.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    {rule.endpoints.length > 0 ? (
                      <div className="overflow-hidden rounded border bg-background">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b bg-muted/20 text-[11px] text-muted-foreground">
                              <th className="px-2.5 py-1.5 font-medium">Destination</th>
                              <th className="px-2.5 py-1.5 font-medium">Protocol</th>
                              <th className="px-2.5 py-1.5 font-medium">Access</th>
                              <th className="px-2.5 py-1.5 font-medium">Mode</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/70">
                            {rule.endpoints.map((ep, idx) => (
                              <tr key={`${ep.host}-${ep.port ?? idx}`}>
                                <td className="px-2.5 py-1.5 font-mono text-foreground">
                                  {ep.host}{ep.port !== undefined ? `:${ep.port}` : ""}
                                </td>
                                <td className="px-2.5 py-1.5 font-mono text-muted-foreground">
                                  {ep.protocol ?? "tcp"}
                                </td>
                                <td className="px-2.5 py-1.5">
                                  {ep.access ? (
                                    <Badge
                                      variant={ep.access === "full" ? "outline" : "secondary"}
                                      className="font-mono text-[10px]"
                                    >
                                      {ep.access}
                                    </Badge>
                                  ) : (
                                    <span className="text-muted-foreground">—</span>
                                  )}
                                </td>
                                <td className="px-2.5 py-1.5">
                                  {ep.enforcement ? (
                                    <StatusBadge
                                      label={ep.enforcement}
                                      tone={ep.enforcement === "enforce" ? "success" : "info"}
                                    />
                                  ) : (
                                    <span className="text-muted-foreground">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {rule.binaries.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Terminal className="size-3" />
                          Allowed binaries:
                        </span>
                        {rule.binaries.map((bin) => (
                          <code
                            key={bin}
                            className="rounded border bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                          >
                            {bin}
                          </code>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </SecurityLayerBlock>

          {/* Layer 2: Filesystem */}
          <SecurityLayerBlock
            icon={<FolderLock className="size-3.5 text-amber-600 dark:text-amber-400" />}
            title="Filesystem"
            protects="System binary tampering, credential theft, and config manipulation."
            enforcementPoint="Landlock LSM (kernel level)"
            runtimeChangeable={false}
            headerExtra={(
              <>
                {parsed.filesystem.includeWorkdir !== undefined ? (
                  <Badge variant="outline" className="h-5 text-[10px]">
                    Workdir: {parsed.filesystem.includeWorkdir ? "Included" : "Excluded"}
                  </Badge>
                ) : null}
                <Badge variant="outline" className="h-5 font-mono text-[10px]">
                  landlock: {parsed.landlockCompatibility ?? "best_effort"}
                </Badge>
              </>
            )}
          >
            <div className="space-y-3.5">
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <FolderOpen className="size-3.5 text-amber-600 dark:text-amber-400" />
                  Read &amp; Write ({parsed.filesystem.readWrite.length})
                </div>
                {parsed.filesystem.readWrite.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {parsed.filesystem.readWrite.map((path) => (
                      <code
                        key={path}
                        className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-800 dark:text-amber-300"
                      >
                        {path}
                      </code>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">None</p>
                )}
              </div>
              <div className="border-t pt-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <FolderLock className="size-3.5 text-muted-foreground" />
                  Read-Only ({parsed.filesystem.readOnly.length})
                </div>
                {parsed.filesystem.readOnly.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {parsed.filesystem.readOnly.map((path) => (
                      <code
                        key={path}
                        className="rounded border bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-foreground"
                      >
                        {path}
                      </code>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">None</p>
                )}
              </div>
            </div>
          </SecurityLayerBlock>

          {/* Layer 3: Process */}
          <SecurityLayerBlock
            icon={<Cpu className="size-3.5 text-indigo-600 dark:text-indigo-400" />}
            title="Process"
            protects="Privilege escalation, fork bombs, and dangerous syscalls."
            enforcementPoint="Seccomp BPF + non-root identity without Linux capabilities"
            runtimeChangeable={false}
          >
            <dl className="grid gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-md border bg-muted/15 p-2.5">
                <dt className="text-[11px] text-muted-foreground">Run as UID</dt>
                <dd className="mt-1 font-mono font-medium text-foreground">
                  {parsed.process.runAsUser ?? "Non-root default"}
                </dd>
              </div>
              <div className="rounded-md border bg-muted/15 p-2.5">
                <dt className="text-[11px] text-muted-foreground">Run as GID</dt>
                <dd className="mt-1 font-mono font-medium text-foreground">
                  {parsed.process.runAsGroup ?? "Non-root default"}
                </dd>
              </div>
              <div className="rounded-md border bg-muted/15 p-2.5">
                <dt className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Shield className="size-3" />
                  Syscall filter
                </dt>
                <dd className="mt-1 font-mono font-medium text-foreground">
                  Seccomp BPF
                </dd>
              </div>
              <div className="rounded-md border bg-muted/15 p-2.5">
                <dt className="text-[11px] text-muted-foreground">Linux capabilities</dt>
                <dd className="mt-1 font-mono font-medium text-foreground">
                  Dropped (ALL)
                </dd>
              </div>
            </dl>
          </SecurityLayerBlock>

          {/* Layer 4: Provider credentials */}
          <SecurityLayerBlock
            icon={<KeyRound className="size-3.5 text-emerald-600 dark:text-emerald-400" />}
            title="Provider credentials"
            protects="Credential exposure and unauthorized service access."
            enforcementPoint="Network policy + profile endpoint binding & proxy substitution"
            runtimeChangeable
            headerExtra={(
              <Badge variant="secondary" className="h-5 font-mono text-[10px] tabular-nums">
                {parsed.providerBindings.length > 0
                  ? `${parsed.providerBindings.length} declared`
                  : "Managed at runtime"}
              </Badge>
            )}
          >
            <div className="space-y-2.5">
              {parsed.inferenceRouting ? (
                <div className="flex items-center justify-between rounded-md border bg-muted/15 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Managed inference route</span>
                  <code className="font-mono font-medium text-foreground">{parsed.inferenceRouting}</code>
                </div>
              ) : null}
              {parsed.providerBindings.length > 0 ? (
                <div className="overflow-hidden rounded border bg-background">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b bg-muted/20 text-[11px] text-muted-foreground">
                        <th className="px-2.5 py-1.5 font-medium">Provider</th>
                        <th className="px-2.5 py-1.5 font-medium">Bound Endpoint</th>
                        <th className="px-2.5 py-1.5 font-medium">Credential Handling</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {parsed.providerBindings.map((binding, idx) => (
                        <tr key={`${binding.source}-${binding.target}-${idx}`}>
                          <td className="px-2.5 py-1.5 font-mono text-foreground">{binding.source}</td>
                          <td className="px-2.5 py-1.5 font-mono text-muted-foreground">{binding.target}</td>
                          <td className="px-2.5 py-1.5">
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {binding.mode}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 text-xs text-muted-foreground">
                  <LockKeyhole className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span>
                    No secrets are stored in this policy YAML. All external service and model credentials are attached to the Sandbox at runtime and injected via OpenShell proxy substitution, bounded by the Network rules above.
                  </span>
                </div>
              )}
            </div>
          </SecurityLayerBlock>

          {parsed.extraTopLevelKeys.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Additional sections present in YAML:{" "}
              <code className={cn("font-mono text-foreground")}>
                {parsed.extraTopLevelKeys.join(", ")}
              </code>
              . Switch to the YAML tab to inspect all raw fields.
            </p>
          ) : null}
        </TabsContent>
      ) : null}

      <TabsContent value="yaml" className="mt-4">
        <RuntimePolicyYamlCode policyYaml={policyYaml} />
      </TabsContent>
    </Tabs>
  );
}

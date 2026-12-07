import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Database, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AccountAvatar } from "@/components/account/account-avatar";
import { SurfacePanel, SurfacePanelContent, SurfacePanelHeader, SurfacePanelTitle } from "@/components/layout/surface-panel";
import { ResourceTimestamp } from "@/components/shared/resource-table";
import { RuntimeStatusBadge } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import { requestPersonalHermes, type PersonalHermesSettings as Settings } from "./personal-hermes-api";

export function PersonalHermesSettings({ projectId }: { projectId: string }) {
  const { t } = useTranslation("workPortal");
  const client = useQueryClient();
  const queryKey = ["personal-hermes-settings", projectId];
  const [draft, setDraft] = useState<string>();
  const settings = useQuery({
    queryKey,
    queryFn: () => requestPersonalHermes<Settings>(projectId, "/settings"),
  });
  const saved = settings.data?.templateInstanceId ?? "";
  const selection = draft ?? saved;
  const assignments = settings.data?.assignments ?? [];
  const save = useMutation({
    mutationFn: () => requestPersonalHermes<Settings>(projectId, "/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ templateInstanceId: selection || null }),
    }),
    onSuccess: (updated) => {
      client.setQueryData(queryKey, updated);
      setDraft(undefined);
    },
  });

  return (
    <SurfacePanel aria-labelledby="personal-hermes-settings-heading">
      <SurfacePanelHeader>
        <SurfacePanelTitle id="personal-hermes-settings-heading">{t("hermes.template")}</SurfacePanelTitle>
      </SurfacePanelHeader>
      <SurfacePanelContent className="space-y-5">
        <p className="text-sm text-muted-foreground">{t("hermes.templateHelp")}</p>
        {settings.isPending ? <p role="status" className="text-sm text-muted-foreground">{t("hermes.loading")}</p> : null}
        {settings.isError && (
          <Button variant="outline" onClick={() => void settings.refetch()}>{t("retry")}</Button>
        )}
        {settings.data && (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
            <label className="grid min-w-0 gap-1.5 text-sm font-medium">
              {t("hermes.templateInstance")}
              <select
                className="h-9 max-w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                disabled={save.isPending}
                value={selection}
                onChange={(event) => setDraft(event.target.value)}
              >
                <option value="">{t("hermes.noTemplate")}</option>
                {saved && settings.data.templates.every(({ id }) => id !== saved) && (
                  <option value={saved} disabled>{t("hermes.missingTemplate")}</option>
                )}
                {settings.data.templates.map(({ id, name, memory }) => (
                  <option key={id} value={id}>{name} · {t(`hermes.${memory}`)}</option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={save.isPending || selection === saved}>{t("hermes.save")}</Button>
            {save.isSuccess && selection === saved && <span role="status" className="text-sm text-muted-foreground">{t("hermes.saved")}</span>}
          </form>
        )}
        {(save.error ?? settings.error) && <p role="alert" className="text-sm text-destructive">{(save.error ?? settings.error)?.message}</p>}

        {settings.data && (
          <div className="space-y-2.5 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">{t("hermes.assignedUsers")}</h3>
              <span className="text-xs tabular-nums text-muted-foreground">{assignments.length}</span>
            </div>
            {assignments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("hermes.noAssignments")}</p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/35 text-xs font-medium text-muted-foreground">
                      <th scope="col" className="px-3 py-2">{t("hermes.colUser")}</th>
                      <th scope="col" className="px-3 py-2">{t("hermes.colInstance")}</th>
                      <th scope="col" className="px-3 py-2">{t("hermes.colStatus")}</th>
                      <th scope="col" className="px-3 py-2">{t("hermes.colMemory")}</th>
                      <th scope="col" className="px-3 py-2">{t("hermes.colUpdated")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {assignments.map((assignment) => {
                      const handle = assignment.user.username && assignment.user.username !== assignment.user.email
                        ? `@${assignment.user.username}`
                        : assignment.user.email;
                      return (
                        <tr key={assignment.instanceId} className="transition-colors hover:bg-muted/25">
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <AccountAvatar
                                identity={{
                                  id: assignment.user.id,
                                  displayName: assignment.user.displayName,
                                  username: assignment.user.username,
                                  email: assignment.user.email,
                                }}
                                className="size-7 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-foreground">{assignment.user.displayName}</div>
                                {handle && <div className="truncate font-mono text-[11px] text-muted-foreground">{handle}</div>}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <Link
                              to="/$projectId/instances/$instanceId"
                              params={{ projectId, instanceId: assignment.instanceId }}
                              className="inline-flex items-center gap-1 font-medium text-link hover:underline"
                            >
                              {assignment.instanceName}
                              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                            </Link>
                            <div className="truncate font-mono text-[11px] text-muted-foreground">{assignment.sandboxName}</div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <RuntimeStatusBadge status={assignment.status} />
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {assignment.durableMemoryId ? (
                              <Link
                                to="/$projectId/memory/$memoryId"
                                params={{ projectId, memoryId: assignment.durableMemoryId }}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-link hover:underline"
                              >
                                <Database className="size-3.5 shrink-0" aria-hidden="true" />
                                {t("hermes.durable")}
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground">{t("hermes.native")}</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <ResourceTimestamp value={assignment.updatedAt} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </SurfacePanelContent>
    </SurfacePanel>
  );
}

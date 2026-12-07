import { useEffect, useRef } from "react";
import type { ProvisioningStage } from "@tali/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Circle, LoaderCircle, MessageSquare, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { resolveProvisioningState } from "@/components/agents/provisioning-state";
import { Button } from "@/components/ui/button";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import { HermesConversations } from "./hermes-conversations";
import { hermesChatRoute } from "./hermes-chat-route";
import "./work.css";
import { HermesWorkspaceHeader, HermesWorkspaceSidebar } from "./hermes-workspace-chrome";
import { requestPersonalHermes, type PersonalHermesStatus } from "./personal-hermes-api";

export interface PersonalHermesWorkspaceProps {
  projectId: string;
  userId: string;
  visible: boolean;
  conversationId: string | null;
}

const hermesPlatform = getAgentPlatformPresentation("hermes");

const stageRank: Record<ProvisioningStage, number> = {
  QUEUED: 0,
  PROVIDER: 1,
  SANDBOX: 2,
  POD: 3,
  RUNTIME: 4,
  ENDPOINT: 5,
  READY: 6,
};

type OnboardingStepState = "done" | "active" | "pending";

function resolveOnboardingSteps(stage: ProvisioningStage, memoryReady: boolean) {
  const rank = stageRank[stage] ?? 0;
  const step1: OnboardingStepState = rank >= stageRank.SANDBOX ? "done" : "active";
  const step2: OnboardingStepState = rank >= stageRank.RUNTIME ? "done" : rank >= stageRank.SANDBOX ? "active" : "pending";
  const step3: OnboardingStepState = (memoryReady && rank >= stageRank.SANDBOX) || rank >= stageRank.ENDPOINT
    ? "done"
    : rank >= stageRank.RUNTIME
      ? "active"
      : "pending";
  const step4: OnboardingStepState = rank >= stageRank.READY
    ? "done"
    : rank >= stageRank.ENDPOINT
      ? "active"
      : "pending";
  return [step1, step2, step3, step4] as const;
}

export function PersonalHermesChat(props: PersonalHermesWorkspaceProps) {
  const { projectId, userId, visible } = props;
  const navigate = useNavigate();
  const { t } = useTranslation("workPortal");
  const client = useQueryClient();
  const queryKey = ["personal-hermes", projectId, userId];
  const autoStartKeyRef = useRef<string | null>(null);
  const status = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestPersonalHermes<PersonalHermesStatus>(projectId, "", { signal }),
    refetchInterval: (query) => query.state.data?.state === "starting" ? 2_000 : false,
  });
  const start = useMutation({
    mutationFn: () => requestPersonalHermes<PersonalHermesStatus>(projectId, "", { method: "POST" }),
    onSuccess: (snapshot) => client.setQueryData(queryKey, snapshot),
  });
  const current = status.data;

  // Automatically trigger onboarding once when a user enters without a personal Hermes instance.
  useEffect(() => {
    const scopeKey = `${projectId}:${userId}`;
    if (!visible || current?.state !== "available" || start.isPending || start.isError) return;
    if (autoStartKeyRef.current === scopeKey) return;
    autoStartKeyRef.current = scopeKey;
    start.mutate();
  }, [current?.state, projectId, start, userId, visible]);

  if (current?.state === "ready") {
    return (
      <HermesConversations
        {...props}
        key={current.instanceId}
        instanceId={current.instanceId}
        instanceName={current.instanceName}
        memory={current.memory}
        durableMemoryId={current.durableMemoryId}
      />
    );
  }

  const onboarding = current?.state === "starting" || start.isPending;
  const pending = status.isPending || onboarding;
  const error = start.error ?? status.error;
  const activeStage: ProvisioningStage = current?.state === "starting" ? current.stage : "QUEUED";
  const memoryReady = current?.state === "starting" ? current.memoryReady : false;
  const instanceName = current?.state === "starting" || current?.state === "unavailable" ? current.instanceName : null;
  const provisioning = resolveProvisioningState({ stage: activeStage, status: "PROVISIONING" });
  const stepStates = resolveOnboardingSteps(activeStage, memoryReady);
  const stepLabels = [
    t("hermes.onboardingStepInstance"),
    t("hermes.onboardingStepIdentity"),
    t("hermes.onboardingStepMemory"),
    t("hermes.onboardingStepEngine"),
  ] as const;

  const description = start.isPending ? t("hermes.starting")
    : current ? t(`hermes.${current.state}`)
      : t(status.isPending ? "hermes.loading" : "hermes.loadError");

  return (
    <>
      <HermesWorkspaceSidebar projectId={projectId} visible={visible} onNewChat={() => {
        void navigate({ to: hermesChatRoute, params: { projectId, conversationId: undefined } });
      }} />
      {visible && (
        <section className="hermes-workspace" aria-label={t("hermes.chatTitle")}>
          <HermesWorkspaceHeader instanceName={instanceName ?? undefined} />
          <div className="hermes-chat-body" data-welcome="true">
            <div className="hermes-welcome w-full max-w-md">
              <div className="relative">
                <AgentPlatformIcon
                  platform={hermesPlatform}
                  className="size-12 rounded-xl shadow-xs"
                  imageClassName="size-8"
                />
                {pending && (
                  <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border border-border bg-card text-primary shadow-2xs" aria-hidden="true">
                    <LoaderCircle className="size-3 motion-safe:animate-spin" />
                  </span>
                )}
              </div>
              <h2>{onboarding ? t("hermes.onboardingTitle") : t("hermes.emptyTitle")}</h2>

              {onboarding ? (
                <div className="mt-2 w-full space-y-4 rounded-lg border border-border bg-card p-5 text-left shadow-xs" role="status" aria-live="polite">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-muted-foreground">{instanceName ?? "personal-hermes"}</span>
                    <span className="tabular-nums font-medium text-foreground">{provisioning.progress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300"
                      style={{ width: `${provisioning.progress}%` }}
                    />
                  </div>
                  <ol className="space-y-2.5 pt-1">
                    {stepLabels.map((label, index) => {
                      const state = stepStates[index]!;
                      return (
                        <li
                          key={label}
                          className={cn(
                            "flex items-center gap-2.5 text-sm",
                            state === "done" && "text-foreground",
                            state === "active" && "font-medium text-foreground",
                            state === "pending" && "text-muted-foreground",
                          )}
                        >
                          {state === "done" ? (
                            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                              <Check className="size-3.5" aria-hidden="true" />
                            </span>
                          ) : state === "active" ? (
                            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                              <LoaderCircle className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="grid size-5 shrink-0 place-items-center text-muted-foreground/60">
                              <Circle className="size-3" aria-hidden="true" />
                            </span>
                          )}
                          <span>{label}</span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : (
                <p className="max-w-md text-sm leading-relaxed text-muted-foreground" role={pending ? "status" : undefined}>
                  {description}
                </p>
              )}

              {error && <p role="alert" className="max-w-md text-sm text-destructive">{error.message}</p>}
              {(status.isError || start.isError || current?.state === "unavailable" || current?.state === "routing_unavailable") && (
                <Button variant="outline" onClick={() => {
                  if (current?.state === "available") {
                    start.reset();
                    start.mutate();
                  } else {
                    start.reset();
                    void status.refetch();
                  }
                }}>
                  <RotateCcw />{t("retry")}
                </Button>
              )}
              {current?.state === "available" && start.isError && (
                <Button onClick={() => start.mutate()}>
                  <MessageSquare />{t("hermes.start")}
                </Button>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

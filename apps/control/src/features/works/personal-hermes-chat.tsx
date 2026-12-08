import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { MessageSquare, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { Button } from "@/components/ui/button";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { hermesChatRoute } from "./hermes-chat-route";
import { HermesConversations } from "./hermes-conversations";
import { HermesOnboardingStage } from "./hermes-onboarding-stage";
import { HermesWorkspaceHeader, HermesWorkspaceSidebar } from "./hermes-workspace-chrome";
import { requestPersonalHermes, type PersonalHermesStatus } from "./personal-hermes-api";
import "./work.css";

export interface PersonalHermesWorkspaceProps {
  projectId: string;
  userId: string;
  visible: boolean;
  conversationId: string | null;
}

const hermesPlatform = getAgentPlatformPresentation("hermes");

export function PersonalHermesChat(props: PersonalHermesWorkspaceProps) {
  const { projectId, userId, visible } = props;
  const navigate = useNavigate();
  const { t } = useTranslation("workPortal");
  const client = useQueryClient();
  const searchStr = useRouterState({ select: (state) => state.location.searchStr });
  const previewOnboarding = new URLSearchParams(searchStr).get("preview") === "onboarding";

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

  if (current?.state === "ready" && !previewOnboarding) {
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

  const onboarding =
    previewOnboarding
    || current?.state === "starting"
    || current?.state === "available"
    || start.isPending
    || status.isPending;
  const error = start.error ?? status.error;
  const showAmbientStage = onboarding && !error;

  const description = start.isPending ? t("hermes.starting")
    : current ? t(`hermes.${current.state}`)
      : t(status.isPending ? "hermes.loading" : "hermes.loadError");

  return (
    <>
      <HermesWorkspaceSidebar
        projectId={projectId}
        visible={visible}
        busy={showAmbientStage}
        onNewChat={() => {
          void navigate({ to: hermesChatRoute, params: { projectId, conversationId: undefined } });
        }}
      />
      {visible && (
        <section className="hermes-workspace" aria-label={t("hermes.chatTitle")}>
          <HermesWorkspaceHeader />
          <div className="hermes-chat-body" data-welcome="true">
            {showAmbientStage ? (
              <HermesOnboardingStage />
            ) : (
              <div className="hermes-welcome w-full max-w-md">
                <AgentPlatformIcon
                  platform={hermesPlatform}
                  className="size-12 rounded-xl shadow-xs"
                  imageClassName="size-8"
                />
                <h2>{t("hermes.emptyTitle")}</h2>
                <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                  {description}
                </p>

                {error && <p role="alert" className="max-w-md text-sm text-destructive">{error.message}</p>}
                {(status.isError || start.isError || current?.state === "unavailable" || current?.state === "routing_unavailable") && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (current?.state === "available") {
                        start.reset();
                        start.mutate();
                      } else {
                        start.reset();
                        void status.refetch();
                      }
                    }}
                  >
                    <RotateCcw />
                    {t("retry")}
                  </Button>
                )}
                {current?.state === "available" && start.isError && (
                  <Button onClick={() => start.mutate()}>
                    <MessageSquare />
                    {t("hermes.start")}
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}

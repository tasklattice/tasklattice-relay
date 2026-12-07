import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useAccessContext } from "@/components/auth/access-context-provider";
import {
  getStoredProjectId,
  projectIdFromPathname,
  replaceProjectInPath,
  storeProjectId,
} from "@/lib/project-storage";
import { getProjects } from "@/services/project";
import {
  selectInitialProject,
  PROJECT_CHANGED_EVENT,
  ProjectContext,
} from "@/components/project/project-context";
import type { Project } from "@/types/project";
import { projectRoleToBuiltinRole } from "@/services/access-context";

function projectIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  return projectIdFromPathname(window.location.pathname);
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { active: activeAccess, options: accessOptions, select: selectAccess } = useAccessContext();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [availableProjects, setAvailableProjects] = useState<Project[]>([]);
  const [currentProject, setCurrentProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [switchingProjectId, setSwitchingProjectId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const replaceProjectInUrl = useCallback(
    (projectId: string) => {
      if (typeof window === "undefined") return;
      const nextUrl = new URL(window.location.href);
      const previousProjectId = projectIdFromPathname(nextUrl.pathname);
      if (!previousProjectId) return;
      if (previousProjectId !== projectId) {
        if (/^\/[^/]+\/works\/?$/.test(nextUrl.pathname)) {
          nextUrl.searchParams.delete("work");
        }
        if (/^\/[^/]+\/chat\/[^/]+\/?$/.test(nextUrl.pathname)) {
          nextUrl.pathname = nextUrl.pathname.split("/").slice(0, 3).join("/");
        }
      }
      nextUrl.pathname = replaceProjectInPath(nextUrl.pathname, projectId);
      router.history.replace(
        `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`,
      );
    },
    [router],
  );

  const refreshProjects = useCallback(async () => {
    const projects = await getProjects();
    const selected =
      projects.find((project) => project.id === currentProject?.id) ??
      projects[0] ??
      null;
    setAvailableProjects(projects);
    setCurrentProject(selected);
    setError("");
    if (selected) {
      storeProjectId(selected.id);
      replaceProjectInUrl(selected.id);
    }
    return projects;
  }, [currentProject?.id, replaceProjectInUrl]);

  useEffect(() => {
    let disposed = false;
    const initialize = async () => {
      setLoading(true);
      setError("");
      try {
        const loaded = await getProjects();
        if (disposed) return;
        if (!loaded.length) {
          setAvailableProjects([]);
          setCurrentProject(null);
          setError("");
          return;
        }
        const projects = loaded;
        const urlProjectId = projectIdFromUrl();
        const storedProjectId = getStoredProjectId();
        const selected = selectInitialProject(
          projects,
          urlProjectId,
          storedProjectId,
        );
        setAvailableProjects(projects);
        setCurrentProject(selected);
        storeProjectId(selected.id);
        replaceProjectInUrl(selected.id);
      } catch (reason) {
        if (disposed) return;
        setAvailableProjects([]);
        setCurrentProject(null);
        setError(
          reason instanceof Error
            ? reason.message
            : "Unable to load projects.",
        );
      } finally {
        if (!disposed) setLoading(false);
      }
    };
    void initialize();
    return () => {
      disposed = true;
    };
  }, [replaceProjectInUrl]);

  const selectProject = useCallback(
    async (projectId: string) => {
      let projectList = availableProjects;
      let nextProject = projectList.find(
        (project) => project.id === projectId,
      );
      if (!nextProject) {
        projectList = await getProjects();
        setAvailableProjects(projectList);
        nextProject = projectList.find((project) => project.id === projectId);
      }
      if (
        switchingProjectId ||
        !nextProject ||
        nextProject.id === currentProject?.id
      ) return;

      setSwitchingProjectId(nextProject.id);
      setError("");
      try {
        const preferredRoleId = activeAccess?.level === "project" ? activeAccess.roleId : null;
        const projectAccessOptions = accessOptions.filter(
          (option) => option.level === "project" && option.resourceId === nextProject.id,
        );
        const accessOption =
          (preferredRoleId
            ? projectAccessOptions.find((option) => option.roleId === preferredRoleId)
            : undefined)
          ?? projectAccessOptions.find(
            (option) => option.roleId === projectRoleToBuiltinRole[nextProject.activeRole],
          )
          ?? projectAccessOptions[0];
        if (!accessOption) {
          throw new Error("No assigned access is available for this Project.");
        }
        const selected = await selectAccess(accessOption);
        if (currentProject) {
          await queryClient.cancelQueries({
            queryKey: ["project", currentProject.id],
          });
        }
        await queryClient.invalidateQueries({
          queryKey: ["project", nextProject.id],
          refetchType: "none",
        });
        setCurrentProject(nextProject);
        storeProjectId(nextProject.id);
        const sameRole = preferredRoleId !== null && selected.roleId === preferredRoleId;
        const onChatConversation = typeof window !== "undefined" && /^\/[^/]+\/chat\/[^/]+/.test(window.location.pathname);
        if (!sameRole || onChatConversation) {
          void router.navigate({ href: selected.target });
        } else {
          replaceProjectInUrl(nextProject.id);
        }
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(PROJECT_CHANGED_EVENT, {
              detail: {
                previousProjectId: currentProject?.id,
                projectId: nextProject.id,
              },
            }),
          );
        }
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Unable to switch projects.",
        );
        throw reason;
      } finally {
        setSwitchingProjectId(null);
      }
    },
    [
      activeAccess,
      availableProjects,
      accessOptions,
      currentProject?.id,
      queryClient,
      replaceProjectInUrl,
      router,
      selectAccess,
      switchingProjectId,
    ],
  );

  useEffect(() => {
    const syncFromHistory = () => {
      const projectId = projectIdFromUrl();
      if (!currentProject) return;
      if (!projectId) {
        return;
      }
      if (projectId === currentProject.id) return;
      if (availableProjects.some((project) => project.id === projectId)) {
        void selectProject(projectId);
      } else {
        replaceProjectInUrl(currentProject.id);
      }
    };
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, [
    availableProjects,
    currentProject,
    replaceProjectInUrl,
    router,
    selectProject,
  ]);

  const value = useMemo(
    () => ({
      availableProjects,
      currentProject,
      error,
      isSwitching: switchingProjectId !== null,
      loading,
      refreshProjects,
      selectProject,
      switchingProjectId,
    }),
    [
      availableProjects,
      currentProject,
      error,
      loading,
      refreshProjects,
      selectProject,
      switchingProjectId,
    ],
  );

  return (
    <ProjectContext.Provider value={value}>
      {children}
    </ProjectContext.Provider>
  );
}

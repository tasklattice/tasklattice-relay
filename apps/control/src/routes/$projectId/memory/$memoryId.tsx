import { createFileRoute, redirect, type SearchSchemaInput } from "@tanstack/react-router";
import {
  MemoryDetailPage,
  type MemoryDetailTab,
  type MemoryLibraryView,
} from "@/features/memory/memory-detail-page";

const VALID_TABS = new Set<MemoryDetailTab>([
  "overview",
  "playground",
  "memories",
  "mental-models",
  "entities",
  "trajectories",
  "settings",
]);

const VALID_VIEWS = new Set<MemoryLibraryView>([
  "facts",
  "experiences",
  "observations",
  "conversations",
]);

export const Route = createFileRoute("/$projectId/memory/$memoryId")({
  validateSearch: (
    search: { tab?: unknown; view?: unknown } & SearchSchemaInput,
  ): { tab: MemoryDetailTab; view?: MemoryLibraryView } => {
    const rawTab = typeof search.tab === "string" ? search.tab : "";
    if (rawTab === "facts" || rawTab === "experiences" || rawTab === "conversations") {
      return { tab: "memories", view: rawTab };
    }
    const tab: MemoryDetailTab = VALID_TABS.has(rawTab as MemoryDetailTab)
      ? (rawTab as MemoryDetailTab)
      : "overview";
    const rawView = typeof search.view === "string" ? search.view : "";
    const view =
      tab === "memories" && VALID_VIEWS.has(rawView as MemoryLibraryView)
        ? (rawView as MemoryLibraryView)
        : undefined;
    return view ? { tab, view } : { tab };
  },
  beforeLoad: ({ location, params, search }) => {
    const sp = new URLSearchParams(location.searchStr);
    if (sp.get("tab") !== search.tab || (search.view && sp.get("view") !== search.view)) {
      throw redirect({
        to: "/$projectId/memory/$memoryId",
        params,
        search,
        replace: true,
      });
    }
  },
  component: MemoryDetailRoute,
});

function MemoryDetailRoute() {
  const { memoryId } = Route.useParams();
  const { tab, view } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <MemoryDetailPage
      memoryId={memoryId}
      tab={tab}
      libraryView={view ?? "facts"}
      onTabChange={(next, nextView) => {
        void navigate({
          search: next === "memories" && nextView ? { tab: next, view: nextView } : { tab: next },
          resetScroll: false,
        });
      }}
    />
  );
}

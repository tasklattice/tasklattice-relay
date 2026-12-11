import { useSyncExternalStore } from "react";
import {
  getPlatformTimezone,
  PREFERENCES_CHANGED_EVENT,
} from "@/lib/platform-preferences";

function subscribe(update: () => void): () => void {
  window.addEventListener(PREFERENCES_CHANGED_EVENT, update);
  return () => window.removeEventListener(PREFERENCES_CHANGED_EVENT, update);
}

export function usePlatformTimezone(): string {
  return useSyncExternalStore(subscribe, getPlatformTimezone, () => "UTC");
}

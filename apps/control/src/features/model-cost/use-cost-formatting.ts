import { useMemo } from "react";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { compactNumber, usd } from "./cost-utils";

export function useCostFormatting() {
  const formatting = usePlatformFormatting();
  return useMemo(() => ({
    ...formatting,
    compactNumber: (value: number) => compactNumber(value, formatting.locale),
    usd: (value: number) => usd(value, formatting.locale),
  }), [formatting]);
}

"use server";

import type { Equipment } from "@/lib/calc/size-system";
import { equipment, settings } from "@/lib/mock-data";

const PEAK_SUN_HOURS = settings.peakSunHours;

/** Active panels from the catalog. Panel wattage lives in `spec`. */
function activePanels(): Equipment[] {
  return equipment.filter((e) => e.kind === "panel" && e.active);
}

/** Find a panel by id, falling back to the default panel when no model is given. */
function findPanel(model?: string | null): Equipment | undefined {
  const panels = activePanels();
  if (!model) return panels.find((p) => p.isDefault) ?? panels[0];
  return panels.find((p) => p.id === model);
}

export async function estimatePanelCount(dailyKwh: number, model?: string | null): Promise<number> {
  if (process.env.NODE_ENV === "production") return 0;
  const panel = findPanel(model);
  if (!panel) {
    // Surface the bad input (still reported to Sentry) instead of crashing on `undefined.watts`.
    throw new Error(
      `Unknown or inactive panel model "${model}". Valid models: ${activePanels().map((p) => p.id).join(", ")}`,
    );
  }
  if (!(panel.spec > 0)) {
    throw new Error(`Panel "${panel.id}" has an invalid wattage (spec=${panel.spec}).`);
  }
  const dailyWhPerPanel = panel.spec * PEAK_SUN_HOURS;
  return Math.ceil((dailyKwh * 1000) / dailyWhPerPanel);
}

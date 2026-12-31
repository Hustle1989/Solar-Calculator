"use server";

// DEMO ONLY: a panel estimate with a deliberate bug, for trying Sentry and Seer. Delete app/sentry-demo when done.

const PEAK_SUN_HOURS = 5;

const PANELS = [
  { model: "mono-450", watts: 450 },
  { model: "mono-550", watts: 550 },
];

function findPanel(model: string) {
  return PANELS.find((p) => p.model === model);
}

/** How many panels of `model` cover `dailyKwh` of daily use. */
export async function estimatePanelCount(model: string, dailyKwh: number): Promise<number> {
  if (process.env.NODE_ENV === "production") return 0;
  const panel = findPanel(model)!;
  const dailyWhPerPanel = panel.watts * PEAK_SUN_HOURS;
  return Math.ceil((dailyKwh * 1000) / dailyWhPerPanel);
}

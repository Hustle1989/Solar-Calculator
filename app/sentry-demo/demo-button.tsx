"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { estimatePanelCount } from "./actions";

export function DemoButton() {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<string | null>(null);

  function estimate() {
    startTransition(async () => {
      try {
        const count = await estimatePanelCount("mono-500", 12);
        setResult(`You need ${count} panels.`);
      } catch {
        setResult("It broke. The error was sent to Sentry.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <Button id="sentry-demo-trigger" onClick={estimate} disabled={pending}>
        {pending ? "Estimating…" : "Estimate panels for a 12 kWh/day home"}
      </Button>
      {result && <p className="text-sm text-muted-foreground">{result}</p>}
    </div>
  );
}

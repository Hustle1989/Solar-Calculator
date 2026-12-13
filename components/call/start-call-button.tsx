"use client";

import { useState } from "react";
import { Loader2Icon, VideoIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCall } from "./call-provider";

/** Rings the other side of a customer's conversation: the advisor for a customer, the customer for an advisor. */
export function StartCallButton({
  customerId,
  peerName,
  label = "Video call",
  className,
  variant = "outline",
  size,
  disabled,
}: {
  customerId: string;
  peerName: string;
  label?: string;
  className?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  disabled?: boolean;
}) {
  const { startCall } = useCall();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      disabled={disabled || pending}
      aria-label={label ? undefined : `Video call ${peerName}`}
      onClick={async () => {
        setPending(true);
        await startCall({ customerId, peerName });
        setPending(false);
      }}
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <VideoIcon />} {label}
    </Button>
  );
}

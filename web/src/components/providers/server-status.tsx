"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useHealth } from "@/lib/queries";

/**
 * Free-tier hosts sleep when idle and take up to a minute to wake. If the health check is
 * still pending after a few seconds, say so instead of letting the app look broken.
 */
export function ServerStatus() {
  const health = useHealth();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!health.isPending) return;
    const t = setTimeout(() => {
      setSlow(true);
    }, 3000);
    return () => {
      clearTimeout(t);
    };
  }, [health.isPending]);

  if (health.isSuccess || (!slow && !health.isError)) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-center text-[13px] text-warning"
    >
      {health.isError ? (
        "The server isn't responding. Please try again in a minute."
      ) : (
        <>
          <Spinner className="size-3" />
          Waking the server up. The first request can take up to a minute.
        </>
      )}
    </div>
  );
}

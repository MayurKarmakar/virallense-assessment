"use client";

import { Toaster as Sonner } from "sonner";

export { toast } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      theme="system"
      toastOptions={{
        classNames: {
          toast: "!bg-card !text-foreground !border !border-border !rounded-xl !shadow-lg",
        },
      }}
    />
  );
}

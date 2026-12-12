"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SidePanel } from "@/components/shared/side-panel";
import { Sheet } from "@/components/ui/sheet";
import { APP_NAME } from "@/lib/constants";
import { Sidebar } from "./sidebar";

/** Fixed sidebar on desktop; the same content in a slide-over menu below 768 px. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The menu is "open at" the page it was opened on, so navigating closes it without an effect.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const menuOpen = openedAt === pathname;
  const setMenuOpen = (open: boolean) => {
    setOpenedAt(open ? pathname : null);
  };

  return (
    <div className="flex h-dvh">
      <aside className="hidden w-72 shrink-0 border-r bg-card md:flex" aria-label="Sidebar">
        <Sidebar />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-card px-2 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open menu"
            onClick={() => {
              setMenuOpen(true);
            }}
          >
            <Menu />
          </Button>
          <span className="text-sm font-semibold">{APP_NAME}</span>
        </header>
        <main id="main" className="min-h-0 flex-1 overflow-hidden">
          {children}
        </main>
      </div>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SidePanel
          side="left"
          title="Menu"
          description="Navigation, chats and account"
          hideTitle
          showCloseButton={false}
          className="max-w-72 p-0"
        >
          <Sidebar />
        </SidePanel>
      </Sheet>
    </div>
  );
}

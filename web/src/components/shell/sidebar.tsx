"use client";

import { FileText, LogOut, MessageSquarePlus, Settings, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Conversation } from "@docchat/shared";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { apiVoid } from "@/lib/api";
import { APP_NAME } from "@/lib/constants";
import { cn } from "@/lib/cn";
import { useConversations, useDeleteConversation, useMe } from "@/lib/queries";

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const conversations = useConversations();
  const remove = useDeleteConversation();
  const [toDelete, setToDelete] = useState<Conversation | null>(null);

  const logout = useMutation({
    mutationFn: () => apiVoid("/auth/logout"),
    onSettled: () => {
      qc.clear();
      router.replace("/login");
    },
  });

  const activeId = /^\/chat\/([^/]+)/.exec(pathname)?.[1];

  return (
    <nav className="flex min-h-0 w-full flex-col" aria-label="Main">
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
          <FileText className="size-4" aria-hidden />
        </span>
        <span className="font-semibold">{APP_NAME}</span>
      </div>

      <div className="space-y-1 px-3">
        <Button asChild variant="secondary" className="w-full justify-start">
          <Link href="/chat">
            <MessageSquarePlus /> New chat
          </Link>
        </Button>
        <NavLink href="/documents" active={pathname.startsWith("/documents")}>
          <FileText /> Documents
        </NavLink>
      </div>

      <h2 className="px-5 pt-5 pb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Chats
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {conversations.isPending ? (
          <div className="space-y-2 px-2 pt-1">
            <Skeleton className="h-7" />
            <Skeleton className="h-7" />
            <Skeleton className="h-7" />
          </div>
        ) : conversations.isError ? (
          <p className="px-2 py-2 text-[13px] text-muted-foreground">
            Couldn&apos;t load chats.{" "}
            <button className="underline" onClick={() => void conversations.refetch()}>
              Retry
            </button>
          </p>
        ) : conversations.data.length === 0 ? (
          <p className="px-2 py-2 text-[13px] text-muted-foreground">
            Your chats will appear here.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.data.map((c) => (
              <li key={c.id} className="group relative">
                <Link
                  href={`/chat/${c.id}`}
                  aria-current={c.id === activeId ? "page" : undefined}
                  className={cn(
                    "block truncate rounded-lg py-1.5 pr-9 pl-2.5 text-sm hover:bg-muted",
                    c.id === activeId && "bg-accent text-accent-foreground hover:bg-accent",
                  )}
                >
                  {c.title}
                </Link>
                <button
                  type="button"
                  aria-label={`Delete chat: ${c.title}`}
                  onClick={() => {
                    setToDelete(c);
                  }}
                  className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground opacity-100 hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t p-3">
        {me.data ? (
          <dl className="grid grid-cols-2 gap-x-2 px-2 text-xs text-muted-foreground">
            <dt>Documents</dt>
            <dd className="text-right text-foreground tabular-nums">
              {me.data.usage.documents} / {me.data.limits.maxDocuments}
            </dd>
            <dt>Questions today</dt>
            <dd className="text-right text-foreground tabular-nums">
              {me.data.usage.questionsToday} / {me.data.limits.maxQuestionsPerDay}
            </dd>
          </dl>
        ) : null}
        <p className="truncate px-2 text-xs text-muted-foreground" title={me.data?.user.email}>
          {me.data?.user.email ?? " "}
        </p>
        <div className="flex gap-1">
          <NavLink href="/settings" active={pathname.startsWith("/settings")} className="flex-1">
            <Settings /> Settings
          </NavLink>
          <Button
            variant="ghost"
            size="sm"
            className="h-9"
            onClick={() => {
              logout.mutate();
            }}
            disabled={logout.isPending}
          >
            <LogOut /> Sign out
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        title="Delete this chat?"
        confirmLabel="Delete chat"
        pending={remove.isPending}
        onConfirm={() => {
          if (!toDelete) return;
          const { id } = toDelete;
          remove.mutate(id, {
            onSuccess: () => {
              setToDelete(null);
              if (id === activeId) router.push("/chat");
            },
          });
        }}
      >
        <p>
          &ldquo;{toDelete?.title}&rdquo; and all of its questions and answers will be removed. Your
          documents are not affected.
        </p>
      </ConfirmDialog>
    </nav>
  );
}

function NavLink({
  href,
  active,
  className,
  children,
}: {
  href: string;
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted [&_svg]:size-4",
        active && "bg-accent text-accent-foreground hover:bg-accent",
        className,
      )}
    >
      {children}
    </Link>
  );
}

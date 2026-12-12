"use client";

import { Pencil } from "lucide-react";
import { useState, type SubmitEvent } from "react";
import type { Conversation } from "@docchat/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { errorMessage } from "@/lib/api";
import { useRenameConversation } from "@/lib/queries";

export function ThreadTitle({ conversation }: { conversation: Conversation }) {
  const rename = useRenameConversation();
  const [editing, setEditing] = useState(false);

  function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = new FormData(e.currentTarget).get("title");
    const title = typeof raw === "string" ? raw.trim() : "";
    if (!title || title === conversation.title) {
      setEditing(false);
      return;
    }
    rename.mutate(
      { id: conversation.id, title: title.slice(0, 120) },
      {
        onSuccess: () => {
          setEditing(false);
        },
        onError: (err) => {
          toast.error(errorMessage(err));
        },
      },
    );
  }

  if (editing) {
    return (
      <form onSubmit={onSubmit} className="flex w-full max-w-md gap-2">
        <Input
          name="title"
          defaultValue={conversation.title}
          maxLength={120}
          aria-label="Chat title"
          className="h-8"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
          }}
        />
        <Button type="submit" size="sm" disabled={rename.isPending}>
          Save
        </Button>
      </form>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1">
      <h1 className="truncate text-sm font-medium">{conversation.title}</h1>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label="Rename chat"
        onClick={() => {
          setEditing(true);
        }}
      >
        <Pencil className="size-3.5" />
      </Button>
    </div>
  );
}

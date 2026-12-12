"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/shared/form-field";
import { Skeleton } from "@/components/ui/skeleton";
import { apiVoid, errorMessage } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { useMe } from "@/lib/queries";

export function SettingsView() {
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: (password: string) => apiVoid("/auth/me", { method: "DELETE", json: { password } }),
    onSuccess: () => {
      qc.clear();
      router.replace("/signup");
    },
    onError: (err) => {
      setError(errorMessage(err));
    },
  });

  function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get("password");
    if (typeof password !== "string" || password.length === 0) {
      setError("Enter your password to confirm.");
      return;
    }
    setError(null);
    remove.mutate(password);
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-8 px-5 py-8">
        <h1 className="text-xl font-semibold">Settings</h1>

        <section aria-labelledby="account" className="space-y-3 rounded-xl border bg-card p-5">
          <h2 id="account" className="font-medium">
            Account
          </h2>
          {me.data ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="break-all">{me.data.user.email}</dd>
              <dt className="text-muted-foreground">Documents</dt>
              <dd>
                {me.data.usage.documents} of {me.data.limits.maxDocuments}
              </dd>
              <dt className="text-muted-foreground">Questions today</dt>
              <dd>
                {me.data.usage.questionsToday} of {me.data.limits.maxQuestionsPerDay} (resets at
                midnight UTC)
              </dd>
              <dt className="text-muted-foreground">Upload limit</dt>
              <dd>
                {formatBytes(me.data.limits.maxUploadBytes)} and{" "}
                {me.data.limits.maxPagesPerDocument} pages per file
              </dd>
            </dl>
          ) : (
            <Skeleton className="h-24" />
          )}
        </section>

        <section
          aria-labelledby="danger"
          className="space-y-3 rounded-xl border border-destructive/40 p-5"
        >
          <h2 id="danger" className="font-medium text-destructive">
            Delete account
          </h2>
          <p className="text-sm text-muted-foreground">
            Permanently removes your account, every document and version, all chats and answers.
            This can&apos;t be undone.
          </p>
          <Button
            variant="destructive"
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
          >
            Delete my account…
          </Button>
        </section>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              Everything you uploaded and asked is erased. Enter your password to confirm.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <FormField
              id="confirm-password"
              name="password"
              type="password"
              label="Password"
              autoComplete="current-password"
              error={error ?? undefined}
              autoFocus
            />
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <Button type="submit" variant="destructive" disabled={remove.isPending}>
                {remove.isPending ? "Deleting…" : "Delete everything"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { z } from "zod";
import { LoginBody, SignupBody } from "@docchat/shared";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/form-field";
import { ApiError, api, errorMessage } from "@/lib/api";
import { keys } from "@/lib/queries";

const UserResponse = z.object({ user: z.object({ id: z.string() }) });

type Mode = "login" | "signup";
type Errors = Partial<Record<"email" | "password" | "form", string>>;

const copy = {
  login: {
    title: "Welcome back",
    sub: "Sign in to see your documents and chats.",
    submit: "Sign in",
    switchText: "New here?",
    switchLink: "Create an account",
    switchHref: "/signup",
    schema: LoginBody,
    path: "/auth/login",
  },
  signup: {
    title: "Create your account",
    sub: "Upload your own documents and ask questions about them.",
    submit: "Create account",
    switchText: "Already have an account?",
    switchLink: "Sign in",
    switchHref: "/login",
    schema: SignupBody,
    path: "/auth/signup",
  },
} as const;

export function AuthForm({ mode }: { mode: Mode }) {
  const c = copy[mode];
  const router = useRouter();
  const qc = useQueryClient();
  const [errors, setErrors] = useState<Errors>({});

  const submit = useMutation({
    mutationFn: (body: unknown) => api(c.path, UserResponse, { json: body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: keys.me });
      router.replace("/chat");
    },
    onError: (err) => {
      const next: Errors = {};
      if (err instanceof ApiError) {
        for (const f of err.fields) {
          if (f.path === "email" || f.path === "password") next[f.path] ??= f.message;
        }
        if (err.status === 409) next.email = err.message;
      }
      if (!next.email && !next.password) next.form = errorMessage(err);
      setErrors(next);
    },
  });

  function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const parsed = c.schema.safeParse({
      email: form.get("email"),
      password: form.get("password"),
    });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "email" || key === "password") next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    submit.mutate(parsed.data);
  }

  return (
    <div className="rounded-2xl border bg-card p-6 shadow-sm">
      <h1 className="text-xl font-semibold">{c.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{c.sub}</p>
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <FormField
          id="email"
          name="email"
          type="email"
          label="Email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
          autoFocus
          required
        />
        <FormField
          id="password"
          name="password"
          type="password"
          label="Password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          error={errors.password}
          hint={mode === "signup" ? "At least 10 characters." : undefined}
          required
        />
        {errors.form ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive"
          >
            {errors.form}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={submit.isPending}>
          {submit.isPending ? "Please wait…" : c.submit}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        {c.switchText}{" "}
        <Link href={c.switchHref} className="font-medium text-primary hover:underline">
          {c.switchLink}
        </Link>
      </p>
    </div>
  );
}

import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { MeResponse } from "@docchat/shared";
import { AskProvider } from "@/components/providers/ask-provider";
import { AppShell } from "@/components/shell/app-shell";
import { serverEnv } from "@/lib/env";
import { keys } from "@/lib/queries";

/**
 * Server-side session check. proxy.ts only looks for a cookie; here the API says whether it is
 * still valid. A good answer is handed to the browser's query cache so the shell paints with the
 * user and their usage already known. If the API is unreachable we render anyway and let the
 * client show the error, rather than throwing a valid user to the login page.
 */
async function loadMe() {
  const cookieHeader = (await cookies()).toString();
  try {
    const res = await fetch(`${serverEnv.API_URL}/api/auth/me`, {
      headers: { cookie: cookieHeader },
      cache: "no-store",
    });
    if (res.status === 401) return "unauthorized" as const;
    if (!res.ok) return null;
    const parsed = MeResponse.safeParse(await res.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const me = await loadMe();
  if (me === "unauthorized") redirect("/login");

  const queryClient = new QueryClient();
  if (me) queryClient.setQueryData(keys.me, me);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AskProvider>
        <AppShell>{children}</AppShell>
      </AskProvider>
    </HydrationBoundary>
  );
}

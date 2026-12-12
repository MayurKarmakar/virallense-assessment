"use client";

import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { isUnauthorized } from "@/lib/api";

/** Pages a signed-out visitor belongs on; a 401 there is the expected answer, not an expiry. */
export const SIGNED_OUT_PAGES = ["/login", "/signup"];

/** Where an unauthorised query should send the user from `pathname`, or null to stay put. */
export function redirectOnUnauthorized(pathname: string): string | null {
  return SIGNED_OUT_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
    ? null
    : "/login";
}

/**
 * One QueryClient per browser tab. An expired session anywhere sends the user to /login, except
 * on the login and signup pages themselves: they ask "who am I?" to skip ahead when already
 * signed in, and the 401 a new visitor gets must not bounce them from signup to login.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({
          onError: (err) => {
            if (!isUnauthorized(err)) return;
            const to = redirectOnUnauthorized(window.location.pathname);
            if (to) router.replace(to);
          },
        }),
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

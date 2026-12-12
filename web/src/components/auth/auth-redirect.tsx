"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useMe } from "@/lib/queries";

/** Already signed in? Skip the login and signup pages. */
export function AuthRedirect() {
  const router = useRouter();
  const me = useMe();
  useEffect(() => {
    if (me.data) router.replace("/chat");
  }, [me.data, router]);
  return null;
}

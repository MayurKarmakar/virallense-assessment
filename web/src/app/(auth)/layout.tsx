import { FileText } from "lucide-react";
import type { ReactNode } from "react";
import { AuthRedirect } from "@/components/auth/auth-redirect";
import { APP_NAME } from "@/lib/constants";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-8 flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
          <FileText className="size-5" aria-hidden />
        </span>
        <span className="text-lg font-semibold">{APP_NAME}</span>
      </div>
      <AuthRedirect />
      {children}
      <p className="mt-8 text-[13px] text-muted-foreground">
        Your documents are private to your account. Answers always show the passage they came from.
      </p>
    </main>
  );
}

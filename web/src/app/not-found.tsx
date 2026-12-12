import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center">
      <EmptyState
        icon={FileQuestion}
        title="Page not found"
        action={
          <Button asChild>
            <Link href="/chat">Back to chat</Link>
          </Button>
        }
      >
        That page doesn&apos;t exist, or it isn&apos;t yours to see.
      </EmptyState>
    </main>
  );
}

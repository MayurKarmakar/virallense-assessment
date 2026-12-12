import type { Metadata } from "next";
import { LibraryView } from "@/components/library/library-view";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage() {
  return <LibraryView />;
}

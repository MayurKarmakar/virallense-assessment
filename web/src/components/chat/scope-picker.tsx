import { Check, ChevronDown, FileText } from "lucide-react";
import type { DocumentSummary } from "@docchat/shared";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { plural } from "@/lib/format";
import { cn } from "@/lib/cn";

/** Which documents a question searches. `null` means all of them. */
export function ScopePicker({
  documents,
  value,
  onChange,
}: {
  documents: readonly DocumentSummary[];
  value: string[] | null;
  onChange: (next: string[] | null) => void;
}) {
  const ready = documents.filter((d) => d.activeVersion);
  const selected = value?.filter((id) => ready.some((d) => d.id === id)) ?? null;
  const label =
    selected === null || selected.length === 0
      ? `All documents (${String(ready.length)})`
      : selected.length === 1
        ? (ready.find((d) => d.id === selected[0])?.title ?? "1 document")
        : plural(selected.length, "document");

  function toggle(id: string) {
    const current = selected ?? [];
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    onChange(next.length === 0 ? null : next);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          disabled={ready.length === 0}
          aria-label={`Search scope: ${label}`}
          className="max-w-[16rem]"
        >
          <FileText />
          <span className="truncate">{label}</span>
          <ChevronDown className="opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">Search in</p>
        <ul className="max-h-72 overflow-y-auto" role="group" aria-label="Documents to search">
          <li>
            <Option
              checked={selected === null || selected.length === 0}
              onClick={() => {
                onChange(null);
              }}
            >
              All documents
            </Option>
          </li>
          {ready.map((d) => (
            <li key={d.id}>
              <Option
                checked={selected?.includes(d.id) ?? false}
                onClick={() => {
                  toggle(d.id);
                }}
              >
                {d.title}
              </Option>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function Option({
  checked,
  onClick,
  children,
}: {
  checked: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted"
    >
      <span
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded border",
          checked && "border-primary bg-primary text-primary-foreground",
        )}
      >
        {checked ? <Check className="size-3" /> : null}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

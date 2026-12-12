import type { ComponentProps } from "react";
import { SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/cn";

/**
 * Slide-over content: header with title and description, then the body.
 * Render it inside a `Sheet` (or `Dialog`) root that owns the open state.
 */
export function SidePanel({
  side = "right",
  title,
  description,
  hideTitle,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof SheetContent>, "title"> & {
  title: string;
  description?: string | undefined;
  hideTitle?: boolean;
}) {
  return (
    <SheetContent
      side={side}
      className={cn("w-full gap-0 sm:max-w-md", className)}
      {...(description ? {} : { "aria-describedby": undefined })}
      {...props}
    >
      <SheetHeader className={cn("border-b px-5 py-4 pr-12", hideTitle && "sr-only")}>
        <SheetTitle className="truncate text-base">{title}</SheetTitle>
        {description ? (
          <SheetDescription className="text-[13px]">{description}</SheetDescription>
        ) : null}
      </SheetHeader>
      {children}
    </SheetContent>
  );
}

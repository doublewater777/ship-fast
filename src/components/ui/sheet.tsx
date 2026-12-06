import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function Sheet({
  open,
  onOpenChange,
  title,
  subtitle,
  headerActions,
  children,
  className,
}: SheetProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" />
        <BaseDialog.Popup
          data-slot="sheet-content"
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex h-full w-[min(860px,96vw)] flex-col border-l border-border bg-background text-foreground shadow-2xl outline-none",
            className
          )}
        >
          <div className="flex items-center justify-between gap-3 border-b border-border bg-card/80 px-5 py-3.5">
            <div className="min-w-0 flex-1">
              {title ? (
                <BaseDialog.Title className="truncate text-sm font-semibold tracking-tight">
                  {title}
                </BaseDialog.Title>
              ) : null}
              {subtitle ? (
                <BaseDialog.Description className="truncate text-xs text-muted-foreground mt-0.5">
                  {subtitle}
                </BaseDialog.Description>
              ) : null}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              <BaseDialog.Close
                aria-label="关闭抽屉"
                className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <X className="size-4" />
              </BaseDialog.Close>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5">{children}</div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

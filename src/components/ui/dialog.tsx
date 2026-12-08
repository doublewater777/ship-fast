import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  className,
}: DialogProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="animate-sf-fade fixed inset-0 z-[60] bg-black/55 backdrop-blur-[3px]" />
        <BaseDialog.Popup
          data-slot="dialog-content"
          className={cn(
            "animate-sf-dialog fixed left-1/2 top-1/2 z-[60] flex max-h-[90dvh] w-[95vw] sm:w-[min(780px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-border bg-card text-card-foreground shadow-2xl outline-none",
            className
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border/80 px-4 py-3 sm:px-5 sm:py-3.5">
            <div className="min-w-0">
              {title ? (
                <BaseDialog.Title className="text-sm font-semibold tracking-tight truncate">
                  {title}
                </BaseDialog.Title>
              ) : null}
              {description ? (
                <BaseDialog.Description className="mt-0.5 text-[11.5px] sm:text-xs text-muted-foreground">
                  {description}
                </BaseDialog.Description>
              ) : null}
            </div>
            <BaseDialog.Close
              aria-label="关闭弹窗"
              className="inline-flex size-8 sm:size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </BaseDialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 sm:p-5">{children}</div>

          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/80 bg-muted/25 px-4 py-3 sm:px-5 rounded-b-2xl">
              {footer}
            </div>
          ) : null}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerNav?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function Sheet({
  open,
  onOpenChange,
  title,
  subtitle,
  headerNav,
  headerActions,
  children,
  className,
}: SheetProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="animate-sf-fade fixed inset-0 z-50 bg-black/55 backdrop-blur-[3px]" />
        <BaseDialog.Popup
          data-slot="sheet-content"
          className={cn(
            "animate-sf-sheet fixed inset-x-0 bottom-0 z-50 flex h-[92dvh] w-full flex-col rounded-t-2xl border-t border-border bg-background text-foreground shadow-2xl outline-none sm:inset-y-0 sm:right-0 sm:left-auto sm:h-full sm:w-[min(900px,94vw)] sm:rounded-none sm:border-t-0 sm:border-l",
            className
          )}
        >
          {/* Mobile Native Sheet Drag Indicator */}
          <div className="flex justify-center pt-2 pb-0.5 sm:hidden bg-card/90 rounded-t-2xl">
            <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
          </div>

          <div className="border-b border-border bg-card/90 px-3.5 py-2.5 sm:px-5 sm:py-3.5 backdrop-blur-md space-y-2 sm:space-y-0">
            <div className="flex items-start sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {headerNav ? (
                  <div className="flex items-center gap-1 shrink-0">
                    {headerNav}
                  </div>
                ) : null}
                <div className="min-w-0 flex-1">
                  {title ? (
                    <BaseDialog.Title className="truncate text-[14.5px] sm:text-[15px] font-semibold tracking-tight">
                      {title}
                    </BaseDialog.Title>
                  ) : null}
                  {subtitle ? (
                    <BaseDialog.Description className="truncate text-[11px] sm:text-xs text-muted-foreground mt-0.5">
                      {subtitle}
                    </BaseDialog.Description>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div className="hidden sm:flex items-center gap-1.5">
                  {headerActions}
                </div>
                <BaseDialog.Close
                  aria-label="关闭抽屉"
                  className="inline-flex size-8 sm:size-7.5 items-center justify-center rounded-lg border border-border bg-background/80 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  <X className="size-4" />
                </BaseDialog.Close>
              </div>
            </div>

            {headerActions ? (
              <div className="flex sm:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                {headerActions}
              </div>
            ) : null}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
            {children}
          </div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

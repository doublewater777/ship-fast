import * as React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

export type MenuEntry =
  | "separator"
  | {
      label: string;
      description?: string;
      shortcut?: string;
      icon?: React.ReactNode;
      onSelect: () => void;
    };

export interface ActionMenuProps {
  items: MenuEntry[];
  ariaLabel?: string;
  trigger?: React.ReactNode;
  triggerClassName?: string;
  align?: "start" | "end";
}

export function ActionMenu({
  items,
  ariaLabel = "更多操作",
  trigger,
  triggerClassName,
  align = "end",
}: ActionMenuProps) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger
        aria-label={ariaLabel}
        className={cn(
          trigger
            ? "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card/85 px-2.5 h-7.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer"
            : "inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card/85 text-muted-foreground shadow-2xs transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer",
          triggerClassName
        )}
      >
        {trigger ?? <MoreHorizontal className="size-3.5" />}
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          sideOffset={6}
          align={align}
          className="z-[70] outline-none"
        >
          <BaseMenu.Popup
            data-slot="dropdown-menu-content"
            className="min-w-52 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl outline-none"
          >
            {items.map((entry, idx) =>
              entry === "separator" ? (
                <BaseMenu.Separator
                  key={`sep-${idx}`}
                  className="my-1.5 h-px bg-border/80"
                />
              ) : (
                <BaseMenu.Item
                  key={entry.label}
                  onClick={entry.onSelect}
                  className="flex w-full cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {entry.icon ? (
                      <span className="text-muted-foreground shrink-0">
                        {entry.icon}
                      </span>
                    ) : null}
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {entry.label}
                      </span>
                      {entry.description ? (
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {entry.description}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {entry.shortcut ? (
                    <kbd className="shrink-0 rounded border border-border bg-muted px-1 py-0.5 font-mono text-[9.5px] text-muted-foreground">
                      {entry.shortcut}
                    </kbd>
                  ) : null}
                </BaseMenu.Item>
              )
            )}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

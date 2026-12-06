import * as React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

export type MenuEntry =
  | "separator"
  | {
      label: string;
      icon?: React.ReactNode;
      onSelect: () => void;
    };

export interface ActionMenuProps {
  items: MenuEntry[];
  ariaLabel?: string;
  trigger?: React.ReactNode;
  align?: "start" | "end";
}

export function ActionMenu({
  items,
  ariaLabel = "更多操作",
  trigger,
  align = "end",
}: ActionMenuProps) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger
        aria-label={ariaLabel}
        className={cn(
          "inline-flex size-7 items-center justify-center rounded-md border border-input bg-background text-muted-foreground shadow-2xs transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer"
        )}
      >
        {trigger ?? <MoreHorizontal className="size-3.5" />}
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner sideOffset={4} align={align} className="z-50 outline-none">
          <BaseMenu.Popup
            data-slot="dropdown-menu-content"
            className="min-w-48 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none"
          >
            {items.map((entry, idx) =>
              entry === "separator" ? (
                <BaseMenu.Separator
                  key={`sep-${idx}`}
                  className="my-1 h-px bg-border"
                />
              ) : (
                <BaseMenu.Item
                  key={entry.label}
                  onClick={entry.onSelect}
                  className="flex w-full cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
                >
                  {entry.icon ? (
                    <span className="text-muted-foreground">{entry.icon}</span>
                  ) : null}
                  <span>{entry.label}</span>
                </BaseMenu.Item>
              )
            )}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

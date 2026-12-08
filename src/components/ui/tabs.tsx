import * as React from "react";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

export interface TabOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export interface SegmentedTabsProps {
  value: string;
  onValueChange: (value: string) => void;
  items: TabOption[];
  ariaLabel?: string;
  size?: "sm" | "default";
  className?: string;
}

export function SegmentedTabs({
  value,
  onValueChange,
  items,
  ariaLabel,
  size = "default",
  className,
}: SegmentedTabsProps) {
  return (
    <BaseTabs.Root
      data-slot="tabs"
      value={value}
      onValueChange={(next) => {
        if (next !== null && next !== undefined) {
          onValueChange(String(next));
        }
      }}
      className={cn("inline-flex max-w-full overflow-x-auto no-scrollbar", className)}
    >
      <BaseTabs.List
        aria-label={ariaLabel}
        className={cn(
          "inline-flex flex-nowrap sm:flex-wrap items-center gap-0.5 rounded-lg border border-border/75 bg-muted/75 p-0.5 shrink-0",
          size === "sm" ? "text-[11px]" : "text-xs"
        )}
      >
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.value}
            value={item.value}
            className={cn(
              "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium text-muted-foreground transition-all duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[selected]:bg-card data-[selected]:text-foreground data-[selected]:shadow-xs data-[selected]:ring-1 data-[selected]:ring-border/60 hover:text-foreground",
              size === "sm" ? "h-7 sm:h-6 px-2.5" : "h-8 sm:h-7 px-3"
            )}
          >
            {item.icon ? <span className="shrink-0 opacity-80">{item.icon}</span> : null}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== "" ? (
              <span className="rounded bg-muted px-1 py-0 font-mono text-[9.5px] text-muted-foreground">
                {item.badge}
              </span>
            ) : null}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
    </BaseTabs.Root>
  );
}

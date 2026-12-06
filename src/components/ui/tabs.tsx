import * as React from "react";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

export interface TabOption {
  value: string;
  label: string;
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
      className={cn("inline-flex", className)}
    >
      <BaseTabs.List
        aria-label={ariaLabel}
        className={cn(
          "inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border/70 bg-muted/70 p-0.5",
          size === "sm" ? "text-[11px]" : "text-xs"
        )}
      >
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.value}
            value={item.value}
            className={cn(
              "inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium text-muted-foreground transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[selected]:bg-background data-[selected]:text-foreground data-[selected]:shadow-2xs hover:text-foreground",
              size === "sm" ? "h-6 px-2" : "h-7 px-2.5"
            )}
          >
            {item.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
    </BaseTabs.Root>
  );
}

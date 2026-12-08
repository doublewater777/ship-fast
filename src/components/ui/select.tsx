import * as React from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SimpleSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  items: SelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export function Select({
  value,
  onValueChange,
  items,
  placeholder,
  ariaLabel,
  className,
}: SimpleSelectProps) {
  const selectedLabel =
    items.find((item) => item.value === value)?.label ?? placeholder ?? value;

  return (
    <BaseSelect.Root
      value={value}
      onValueChange={(next) => {
        if (next !== null && next !== undefined) {
          onValueChange(String(next));
        }
      }}
    >
      <BaseSelect.Trigger
        data-slot="select-trigger"
        aria-label={ariaLabel}
        className={cn(
          "flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card/85 px-2.5 text-xs text-foreground shadow-2xs transition-colors hover:bg-accent/55 hover:border-foreground/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 cursor-pointer",
          className
        )}
      >
        <span className="truncate">{selectedLabel}</span>
        <BaseSelect.Icon className="text-muted-foreground shrink-0">
          <ChevronDown className="size-3.5" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          sideOffset={5}
          align="start"
          className="z-[75] outline-none"
        >
          <BaseSelect.Popup
            data-slot="select-content"
            className="min-w-[var(--anchor-width)] max-h-72 overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl outline-none"
          >
            {items.map((item) => (
              <BaseSelect.Item
                key={item.value}
                value={item.value}
                data-slot="select-item"
                className="relative flex w-full cursor-pointer select-none items-center rounded-lg py-1.5 pl-2.5 pr-7 text-xs outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
              >
                <BaseSelect.ItemText>{item.label}</BaseSelect.ItemText>
                <BaseSelect.ItemIndicator className="absolute right-2 flex items-center justify-center text-emerald-500">
                  <Check className="size-3.5" />
                </BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

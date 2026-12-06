import * as React from "react";
import { Progress as BaseProgress } from "@base-ui/react/progress";
import { cn } from "@/lib/utils";

export interface ProgressProps {
  value: number;
  max?: number;
  ariaLabel?: string;
  className?: string;
  indicatorClassName?: string;
}

export function Progress({
  value,
  max = 100,
  ariaLabel,
  className,
  indicatorClassName,
}: ProgressProps) {
  const safeVal = Math.max(0, Math.min(max, Number(value) || 0));
  return (
    <BaseProgress.Root
      data-slot="progress"
      value={safeVal}
      max={max}
      aria-label={ariaLabel}
      className={cn("w-full", className)}
    >
      <BaseProgress.Track className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <BaseProgress.Indicator
          className={cn(
            "h-full rounded-full bg-foreground/85 transition-all",
            indicatorClassName
          )}
        />
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}

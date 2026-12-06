import * as React from "react";
import { Slider as BaseSlider } from "@base-ui/react/slider";
import { cn } from "@/lib/utils";

export interface SliderProps {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel?: string;
  className?: string;
}

export function Slider({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  ariaLabel,
  className,
}: SliderProps) {
  return (
    <BaseSlider.Root
      data-slot="slider"
      value={value}
      min={min}
      max={max}
      step={step}
      onValueChange={(next) => {
        const num = Array.isArray(next) ? next[0] : next;
        if (typeof num === "number" && !Number.isNaN(num)) {
          onValueChange(num);
        }
      }}
      className={cn("relative flex w-full touch-none select-none items-center py-2", className)}
    >
      <BaseSlider.Control className="flex w-full items-center cursor-pointer">
        <BaseSlider.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary">
          <BaseSlider.Indicator className="h-full bg-primary rounded-full" />
          <BaseSlider.Thumb
            aria-label={ariaLabel}
            className="block size-3.5 rounded-full border border-primary bg-background shadow-xs ring-offset-background transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

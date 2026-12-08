import * as React from "react";
import { cn } from "@/lib/utils";

export function ScoreRing({
  score,
  isPending = false,
  size = 44,
  strokeWidth = 3.5,
  label,
  className,
}: {
  score: number;
  isPending?: boolean;
  size?: number;
  strokeWidth?: number;
  label?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - (isPending ? 0 : clamped / 100));

  const tone = isPending
    ? {
        stroke: "stroke-muted-foreground/40",
        text: "text-muted-foreground",
        bg: "bg-muted/50 border-border",
      }
    : clamped >= 70
      ? {
          stroke: "stroke-emerald-500",
          text: "text-emerald-600 dark:text-emerald-400",
          bg: "bg-emerald-500/[0.06] border-emerald-500/25",
        }
      : clamped >= 55
        ? {
            stroke: "stroke-blue-500",
            text: "text-blue-600 dark:text-blue-400",
            bg: "bg-blue-500/[0.06] border-blue-500/25",
          }
        : {
            stroke: "stroke-amber-500/80",
            text: "text-foreground/85",
            bg: "bg-muted/45 border-border",
          };

  return (
    <div
      className={cn(
        "inline-flex flex-col items-center justify-center rounded-xl border px-2 py-1.5",
        tone.bg,
        className
      )}
    >
      <div
        className="relative inline-flex items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={strokeWidth}
            className="stroke-border/70"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={strokeWidth}
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            className={cn("transition-all duration-300", tone.stroke)}
          />
        </svg>
        <span
          className={cn(
            "absolute font-mono font-bold tabular-nums leading-none",
            size >= 50 ? "text-sm" : "text-[11.5px]",
            tone.text
          )}
        >
          {isPending ? "--" : clamped.toFixed(0)}
        </span>
      </div>
      {label ? (
        <span className="mt-0.5 text-[9.5px] font-medium text-muted-foreground leading-none">
          {label}
        </span>
      ) : null}
    </div>
  );
}

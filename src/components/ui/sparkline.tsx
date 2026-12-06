import * as React from "react";
import { cn } from "@/lib/utils";

export interface SparklinePoint {
  date: string;
  rating_count: number;
  chart_rank?: number | null;
  search_rank?: number | null;
}

export function TrendSparkline({
  points,
  velocityFallback = 0,
  width = 88,
  height = 24,
  className,
}: {
  points: SparklinePoint[];
  velocityFallback?: number;
  width?: number;
  height?: number;
  className?: string;
}) {
  if (!Array.isArray(points) || points.length === 0) return null;

  // Single-day baseline: render a clean velocity pulse bar + baseline dot
  if (points.length === 1) {
    const pulsePct = Math.min(100, Math.max(14, Math.round(velocityFallback * 12)));
    return (
      <div
        className={cn("inline-flex flex-col items-end gap-0.5", className)}
        title={`基准采样日 ${points[0].date}：${points[0].rating_count} 评（采集新一期快照后自动生成折线）`}
      >
        <div className="flex h-3 w-20 items-center gap-1">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-emerald-500/75"
              style={{ width: `${pulsePct}%` }}
            />
          </div>
          <span className="size-1.5 rounded-full bg-emerald-500" />
        </div>
        <span className="font-mono text-[9.5px] text-muted-foreground tabular-nums">
          基准 {points[0].date.slice(5)}
        </span>
      </div>
    );
  }

  const values = points.map((p) => Number(p.rating_count || 0));
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = Math.max(1, maxVal - minVal);
  const padX = 3;
  const padY = 3;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = values.map((v, idx) => {
    const x = padX + (idx / Math.max(1, values.length - 1)) * innerW;
    const y =
      maxVal === minVal
        ? height / 2
        : padY + innerH - ((v - minVal) / range) * innerH;
    return { x, y };
  });

  const pathD = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const isRising = values[values.length - 1] > values[0];
  const last = coords[coords.length - 1];
  const strokeColor = isRising ? "#10b981" : "#64748b";

  return (
    <div
      className={cn("inline-flex flex-col items-end", className)}
      title={points
        .map((p) => `${p.date}: ${p.rating_count}评${p.chart_rank ? ` (#${p.chart_rank})` : ""}`)
        .join(" → ")}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible"
        aria-label="评分数增长趋势"
      >
        <path
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={last.x} cy={last.y} r={2.4} fill={strokeColor} />
      </svg>
      <span className="font-mono text-[9.5px] text-muted-foreground tabular-nums">
        {points[0].date.slice(5)}→{points[points.length - 1].date.slice(5)}
      </span>
    </div>
  );
}

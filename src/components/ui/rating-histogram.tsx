import * as React from "react";
import { cn } from "@/lib/utils";

export interface RatingHistogramData {
  value?: number | null;
  ratingCount?: number | null;
  ratingCountList?: number[] | null;
  percentages?: number[] | null;
}

export function RatingHistogram({
  histogram,
  className,
}: {
  histogram?: RatingHistogramData | null;
  className?: string;
}) {
  const list = histogram?.ratingCountList;
  if (!Array.isArray(list) || list.length !== 5) return null;

  const nums = list.map((n) => Math.max(0, Number(n) || 0));
  const total = nums.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return null;

  // Apple's `ratingCountList` is ordered [1★, 2★, 3★, 4★, 5★]; display 5★ down to 1★
  const rows = [5, 4, 3, 2, 1].map((star) => {
    const count = nums[star - 1] ?? 0;
    const pct = Math.round((count / total) * 100);
    return { star, count, pct };
  });

  return (
    <div
      data-slot="rating-histogram"
      className={cn(
        "rounded-lg border border-border/70 bg-muted/25 px-3 py-2",
        className
      )}
    >
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground/85">1–5★ 星级分布</span>
        <span className="font-mono tabular-nums">
          5★ 占比 {rows[0].pct}% · 1–2★ 差评占比 {rows[3].pct + rows[4].pct}%
        </span>
      </div>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.star} className="flex items-center gap-2 text-[10.5px]">
            <span className="w-6 shrink-0 font-mono text-muted-foreground tabular-nums">
              {r.star}★
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  r.star >= 4
                    ? "bg-amber-500/85"
                    : r.star === 3
                      ? "bg-muted-foreground/55"
                      : "bg-rose-500/80"
                )}
                style={{ width: `${Math.max(r.pct, r.count > 0 ? 2 : 0)}%` }}
              />
            </div>
            <span className="w-8 shrink-0 text-right font-mono text-muted-foreground tabular-nums">
              {r.pct}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

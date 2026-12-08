import * as React from "react";
import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("sf-skeleton rounded-md", className)}
      {...props}
    />
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="terminal-card overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border bg-muted/45 px-4 py-2.5 flex items-center justify-between gap-4">
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3.5 w-28 hidden md:block" />
        <Skeleton className="h-3.5 w-24 hidden lg:block" />
        <Skeleton className="h-3.5 w-20" />
      </div>
      <div className="divide-y divide-border/50">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Skeleton className="h-4 w-5 shrink-0" />
              <div className="space-y-1.5 flex-1 max-w-[220px]">
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-2.5 w-3/5" />
              </div>
            </div>
            <Skeleton className="h-6 w-14 rounded-md shrink-0" />
            <div className="hidden md:flex items-center gap-1.5 shrink-0">
              <Skeleton className="h-5 w-16 rounded-md" />
              <Skeleton className="h-5 w-14 rounded-md" />
            </div>
            <div className="hidden lg:block space-y-1 text-right shrink-0">
              <Skeleton className="h-3.5 w-24 ml-auto" />
              <Skeleton className="h-2.5 w-16 ml-auto" />
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Skeleton className="h-6 w-12 rounded-md" />
              <Skeleton className="h-6 w-14 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2 2xl:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="terminal-card rounded-xl border border-border bg-card p-4 space-y-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3 w-4/5" />
            </div>
            <Skeleton className="size-11 rounded-xl shrink-0" />
          </div>
          <div className="flex gap-1.5">
            <Skeleton className="h-5 w-16 rounded-md" />
            <Skeleton className="h-5 w-20 rounded-md" />
            <Skeleton className="h-5 w-24 rounded-md" />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
          <Skeleton className="h-16 w-full rounded-lg" />
          <div className="flex gap-2 pt-1">
            <Skeleton className="h-7 flex-1 rounded-lg" />
            <Skeleton className="h-7 flex-1 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

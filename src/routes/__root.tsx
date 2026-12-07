import type { ReactNode } from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router";
import { Toaster } from "sonner";
import appStyles from "@/styles/app.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ShipFast · 出海 iOS 机会雷达" },
    ],
    links: [{ rel: "stylesheet", href: appStyles }],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <BaseTooltip.Provider delay={140} closeDelay={260}>
        <Outlet />
      </BaseTooltip.Provider>
      <Toaster position="bottom-right" richColors closeButton />
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

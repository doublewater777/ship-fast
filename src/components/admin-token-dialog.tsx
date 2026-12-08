import React, { useEffect, useState } from "react";
import { Check, Keyboard, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export interface AdminTokenDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTokenSaved?: (hasToken: boolean) => void;
}

const SHORTCUT_LIST = [
  { keys: "⌘ + K", desc: "打开全局快搜面板（搜 5,614+ App / 赛道 / 粘贴 App Store 链接）" },
  { keys: "/", desc: "一键聚焦顶部双通道搜索框" },
  { keys: "J / K", desc: "在投研矩阵表中上下切换高亮行（抽屉打开时自动翻阅上一条/下一条赛道）" },
  { keys: "Enter", desc: "立即滑出当前高亮赛道的 360° 全维解剖抽屉" },
  { keys: "P / S", desc: "将当前高亮赛道一键加入同屏 PK 对比篮 (P) 或立项组合池 (S)" },
  { keys: "Alt + 1..6", desc: "秒切六大核心工作台模块（赛道雷达 / 应用库 / 异动 / 并购 / 帝国 / 沙盘）" },
  { keys: "?", desc: "打开快捷键与云端写入鉴权面板" },
  { keys: "ESC", desc: "关闭当前抽屉、弹窗或命令面板" },
];

export function AdminTokenDialog({
  open,
  onOpenChange,
  onTokenSaved,
}: AdminTokenDialogProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [savedExists, setSavedExists] = useState(false);

  useEffect(() => {
    if (open && typeof window !== "undefined") {
      const existing = window.localStorage.getItem("radar_admin_token") || "";
      setTokenInput(existing);
      setSavedExists(Boolean(existing.trim()));
    }
  }, [open]);

  const handleSave = () => {
    const clean = tokenInput.trim();
    if (typeof window !== "undefined") {
      if (clean) {
        window.localStorage.setItem("radar_admin_token", clean);
        setSavedExists(true);
        onTokenSaved?.(true);
        toast.success("已保存云端 RADAR_ADMIN_TOKEN，可随时触发边缘深抓与收录");
      } else {
        window.localStorage.removeItem("radar_admin_token");
        setSavedExists(false);
        onTokenSaved?.(false);
        toast.info("已清除本地保存的管理员令牌");
      }
    }
    onOpenChange(false);
  };

  const handleClear = () => {
    setTokenInput("");
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("radar_admin_token");
    }
    setSavedExists(false);
    onTokenSaved?.(false);
    toast.info("已清除本地保存的管理员令牌");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="w-[min(540px,94vw)]"
      title={
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-emerald-500" />
          <span>云端写入鉴权 & 终端键盘快捷键</span>
          {savedExists ? (
            <Badge variant="emerald">已授权写入</Badge>
          ) : (
            <Badge variant="secondary">只读浏览模式</Badge>
          )}
        </div>
      }
      description="所有检索、估值、PK 对比与未入库 App Store 实时拆解均免令牌开放；仅在向云端 D1 写入快照或边缘深抓时校验 Bearer 令牌。"
      footer={
        <div className="flex w-full items-center justify-between">
          {savedExists ? (
            <Button variant="outline" size="sm" onClick={handleClear}>
              <Trash2 className="size-3.5" />
              清除本地令牌
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              关闭
            </Button>
            <Button size="sm" onClick={handleSave}>
              <Check className="size-3.5" />
              保存配置
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="space-y-1.5 rounded-lg border border-border bg-muted/25 p-3">
          <label className="flex items-center gap-1.5 font-semibold text-foreground">
            <KeyRound className="size-3.5 text-amber-500" />
            Cloudflare 边缘写入令牌 (RADAR_ADMIN_TOKEN)
          </label>
          <Input
            type="password"
            placeholder="粘贴 .env 或 Cloudflare Secrets 中的 RADAR_ADMIN_TOKEN…"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSave();
            }}
          />
          <p className="text-[11px] text-muted-foreground">
            仅保存在当前浏览器 <code className="font-mono">localStorage</code>，通过{" "}
            <code className="font-mono">Authorization: Bearer</code> 发送，绝不拼入 URL。
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex items-center gap-1.5 font-semibold">
            <Keyboard className="size-3.5 text-blue-500" />
            高效键盘流快捷键
          </div>
          <div className="divide-y divide-border/60">
            {SHORTCUT_LIST.map((s) => (
              <div
                key={s.keys}
                className="flex items-center justify-between gap-3 py-1.5"
              >
                <span className="text-muted-foreground">{s.desc}</span>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground">
                  {s.keys}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

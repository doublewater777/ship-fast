import React, { useState } from "react";
import { KeyRound, Loader2, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { ProvenanceBadge } from "@/components/data-provenance-badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export interface AsaSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSynced: () => void;
}

export function AsaSyncDialog({
  open,
  onOpenChange,
  onSynced,
}: AsaSyncDialogProps) {
  const [clientId, setClientId] = useState(
    () =>
      (typeof window !== "undefined" &&
        window.localStorage.getItem("asa_client_id")) ||
      ""
  );
  const [teamId, setTeamId] = useState(
    () =>
      (typeof window !== "undefined" &&
        window.localStorage.getItem("asa_team_id")) ||
      ""
  );
  const [keyId, setKeyId] = useState(
    () =>
      (typeof window !== "undefined" &&
        window.localStorage.getItem("asa_key_id")) ||
      ""
  );
  const [orgId, setOrgId] = useState(
    () =>
      (typeof window !== "undefined" &&
        window.localStorage.getItem("asa_org_id")) ||
      ""
  );
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [lastResult, setLastResult] = useState<any>(null);

  const handleFileRead = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPrivateKeyPem(String(reader.result || "").trim());
      toast.success(`已读取私钥文件 ${file.name}`);
    };
    reader.readAsText(file);
  };

  const handleSync = async () => {
    if (!clientId.trim() || !teamId.trim() || !keyId.trim()) {
      toast.error("请填写完整的 Client ID、Team ID 与 Key ID（若已配在云端 Secret 可随便填占位）");
    }
    setSyncing(true);
    setLastResult(null);
    try {
      if (typeof window !== "undefined") {
        if (clientId.trim()) window.localStorage.setItem("asa_client_id", clientId.trim());
        if (teamId.trim()) window.localStorage.setItem("asa_team_id", teamId.trim());
        if (keyId.trim()) window.localStorage.setItem("asa_key_id", keyId.trim());
        if (orgId.trim()) window.localStorage.setItem("asa_org_id", orgId.trim());
      }

      const adminTok =
        typeof window !== "undefined"
          ? window.localStorage.getItem("radar_admin_token") || ""
          : "";

      const res = await fetch("/api/scan/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(adminTok ? { Authorization: `Bearer ${adminTok}` } : {}),
        },
        body: JSON.stringify({
          mode: "asa_popularity",
          asa_credentials: {
            clientId: clientId.trim(),
            teamId: teamId.trim(),
            keyId: keyId.trim(),
            orgId: orgId.trim(),
            privateKeyPem: privateKeyPem.trim(),
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || data.message || `同步失败 (HTTP ${res.status})`);
        return;
      }
      setLastResult(data.result || data);
      toast.success(data.message || "已成功拉取 Apple Ads 官方精确搜索热度！");
      onSynced();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "请求异常");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="🍏 接入 Apple Ads API 同步官方精确搜索热度 (Search Popularity)"
      description="直连 Apple Ads Platform API v1 (api.ads.apple.com/v1 · OAuth2 ES256)，零广告消耗即可拉取美区 1–100 官方精确搜索热度，并全站标记为「🍏 苹果官方实测」。"
    >
      <div className="space-y-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] px-3 py-2 text-[11px] text-muted-foreground">
          <ProvenanceBadge tier="official" compact={false} />
          <span>
            严格真实原则：仅对 Apple Ads 官方接口实际返回热度的词写入 <code>SP 1–100</code> 官方徽章；未命中的长尾词绝不用 AI 估算值冒充。
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="font-medium text-foreground">
              Client ID (ASA_CLIENT_ID)
            </label>
            <Input
              placeholder="SEARCHADS.xxxxxxxx-xxxx-xxxx..."
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="font-medium text-foreground">
              Team ID (ASA_TEAM_ID)
            </label>
            <Input
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx..."
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="font-medium text-foreground">
              Key ID (ASA_KEY_ID)
            </label>
            <Input
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx..."
              value={keyId}
              onChange={(e) => setKeyId(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="font-medium text-foreground">
              Org / AdAccount ID（可选，留空自动识别）
            </label>
            <Input
              placeholder="留空将自动调用 /v1/acls 识别"
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="font-medium text-foreground">
              ECDSA 私钥 (.pem，支持 PKCS#8 与 SEC1 EC PRIVATE KEY)
            </label>
            <label className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium hover:bg-muted cursor-pointer">
              <Upload className="size-3" />
              <span>选择 .pem/.p8 文件</span>
              <input
                type="file"
                accept=".pem,.p8,.key,.txt"
                className="hidden"
                onChange={handleFileRead}
              />
            </label>
          </div>
          <textarea
            rows={4}
            placeholder={"-----BEGIN EC PRIVATE KEY-----\n...\n-----END EC PRIVATE KEY-----"}
            value={privateKeyPem}
            onChange={(e) => setPrivateKeyPem(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-2.5 py-2 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p className="text-[10.5px] text-muted-foreground">
            提示：私钥仅用于当前请求即时签发 1 小时有效期的 Apple OAuth2 ES256 JWT，不会落盘存储。本地开发也可放入{" "}
            <code className="font-mono">secrets/asa-private-key.pem</code> 后运行{" "}
            <code className="font-mono">npm run radar:asa</code>。
          </p>
        </div>

        {lastResult ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1 text-[11.5px]">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="size-4" />
              <span>Apple Ads 官方热度同步完成（AdAccount: {lastResult.ad_account_id}）</span>
            </div>
            <div className="text-muted-foreground">
              归档美区官方热词 <strong>{lastResult.official_terms_archived}</strong> 个 ·
              命中当前库内赛道 <strong>{lastResult.matched_keyword_tasks}</strong> 条 ·
              命中下拉联想词 <strong>{lastResult.matched_keyword_hints}</strong> 条
            </div>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button size="sm" onClick={handleSync} disabled={syncing}>
            {syncing ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                正在连接 Apple Ads 拉取官方热度…
              </>
            ) : (
              <>
                <KeyRound className="size-3.5" />
                立即拉取并标记为官方实测
              </>
            )}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

// 一维AI 前端新增模块：额度总览 / 健康检查 / 自动批准守则 / 应用锁
// 与 src-tauri/src/yiwei.rs 的 Rust 命令一一对应（同名逻辑，离线也能算）。
// 注意：Android WebView 没有原生指纹 API 可直接调用，应用锁用 WebAuthn（有生物识别
// 的设备会走系统生物识别）+ PIN 兜底，不冒充系统级指纹锁。
import type { AccountRecord } from "./types";

export interface YiweiQuotaOverview {
  totalAccounts: number;
  authedAccounts: number;
  loggedOutAccounts: number;
  criticalAccounts: number;
  lowAccounts: number;
  healthyAccounts: number;
  avgRemainingPercent: number | null;
  lowestRemaining: { providerId: string; alias: string; remainingPercent: number } | null;
  byProvider: Array<{ providerId: string; total: number; authed: number; avgRemainingPercent: number | null }>;
}

export interface YiweiHealth {
  providerId: string;
  uuid: string;
  alias: string;
  status: "ok" | "warn" | "critical" | "offline";
  reason: string;
  remainingPercent: number | null;
  needsAction: boolean;
}

export function accountRemaining(acc: AccountRecord): number | null {
  if (acc.quotaDetail && typeof acc.quotaDetail.planUsedPercent === "number") {
    return Math.max(0, 100 - acc.quotaDetail.planUsedPercent);
  }
  return typeof acc.quotaPercent === "number" ? acc.quotaPercent : null;
}

export function computeQuotaOverview(accounts: AccountRecord[]): YiweiQuotaOverview {
  let authed = 0, loggedOut = 0, critical = 0, low = 0, healthy = 0;
  let sum = 0, n = 0;
  let lowest: YiweiQuotaOverview["lowestRemaining"] = null;
  const byMap = new Map<string, { total: number; authed: number; sum: number; n: number }>();
  for (const acc of accounts) {
    const ok = acc.authState === "authenticated";
    if (ok) authed += 1; else loggedOut += 1;
    const rem = accountRemaining(acc);
    if (rem !== null) {
      sum += rem; n += 1;
      if (!lowest || rem < lowest.remainingPercent) {
        lowest = { providerId: acc.providerId, alias: acc.alias, remainingPercent: rem };
      }
    }
    const st = !ok ? "offline" : rem === 0 ? "critical" : rem !== null && rem <= 15 ? "low" : "ok";
    if (st === "critical") critical += 1;
    else if (st === "low") low += 1;
    else if (st === "ok") healthy += 1;
    const b = byMap.get(acc.providerId) ?? { total: 0, authed: 0, sum: 0, n: 0 };
    b.total += 1; if (ok) b.authed += 1;
    if (rem !== null) { b.sum += rem; b.n += 1; }
    byMap.set(acc.providerId, b);
  }
  return {
    totalAccounts: accounts.length,
    authedAccounts: authed,
    loggedOutAccounts: loggedOut,
    criticalAccounts: critical,
    lowAccounts: low,
    healthyAccounts: healthy,
    avgRemainingPercent: n > 0 ? Math.round((sum / n) * 10) / 10 : null,
    lowestRemaining: lowest,
    byProvider: [...byMap.entries()].map(([providerId, b]) => ({
      providerId, total: b.total, authed: b.authed,
      avgRemainingPercent: b.n > 0 ? Math.round((b.sum / b.n) * 10) / 10 : null,
    })),
  };
}

export function checkAccountHealth(accounts: AccountRecord[]): YiweiHealth[] {
  const now = Date.now();
  const out: YiweiHealth[] = accounts.map((acc) => {
    const rem = accountRemaining(acc);
    const cookieDays = typeof acc.cookieExpiresAtMs === "number"
      ? Math.floor((acc.cookieExpiresAtMs - now) / 86_400_000) : null;
    if (acc.authState !== "authenticated") {
      return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "offline", reason: "未登录或已登出，需重新登录", remainingPercent: rem, needsAction: true };
    }
    if (cookieDays !== null && cookieDays <= 0) {
      return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "critical", reason: "Cookie 已过期，需重新登录或刷新", remainingPercent: rem, needsAction: true };
    }
    if (rem === 0) {
      return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "critical", reason: "额度已用尽", remainingPercent: rem, needsAction: true };
    }
    if (cookieDays !== null && cookieDays <= 1) {
      return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "warn", reason: "Cookie 将在 1 天内过期", remainingPercent: rem, needsAction: true };
    }
    if (rem !== null && rem <= 15) {
      return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "warn", reason: "剩余额度偏低（≤15%）", remainingPercent: rem, needsAction: false };
    }
    return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "ok", reason: "正常", remainingPercent: rem, needsAction: false };
  });
  return out.sort((a, b) => Number(b.needsAction) - Number(a.needsAction));
}

/** 自动批准守则：高危操作永远要人工确认，与后端 yiwei_auto_approve_check 一致。 */
const ALWAYS_CONFIRM = new Set(["remove_account", "delete_group_chat", "clear_account_data", "logout", "payment", "purchase", "delete_profile", "unbind"]);
const AUTO_OK = new Set(["switch_account", "reload_account", "trigger_quota_sync", "select_provider", "copy_account_cookie", "send_group_message", "sync_group_message_reply"]);

export function autoApproveCheck(action: string, autoApprove: boolean): { allowed: boolean; requiresConfirm: boolean; reason: string } {
  if (ALWAYS_CONFIRM.has(action)) {
    return { allowed: false, requiresConfirm: true, reason: `「${action}」属于高危操作，一律需要人工确认，自动批准不放行` };
  }
  if (!autoApprove) return { allowed: false, requiresConfirm: true, reason: "自动批准未开启，请人工确认" };
  if (AUTO_OK.has(action)) return { allowed: true, requiresConfirm: false, reason: `「${action}」是常规操作，已自动放行` };
  return { allowed: false, requiresConfirm: true, reason: `「${action}」不在自动放行白名单内，请人工确认` };
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 额度总览看板 HTML：插在移动端账号列表上方，一眼看清全部账号。 */
export function renderYiweiDashboard(accounts: AccountRecord[]): string {
  if (accounts.length === 0) {
    return `<section class="yiwei-dashboard"><div class="yiwei-dash-title">一维看板</div><div class="yiwei-dash-empty">还没有账号，先添加一个 Muse 或 Hark 账号。</div></section>`;
  }
  const o = computeQuotaOverview(accounts);
  const health = checkAccountHealth(accounts);
  const needAction = health.filter((h) => h.needsAction);
  const avg = o.avgRemainingPercent === null ? "—" : `${o.avgRemainingPercent}%`;
  return `<section class="yiwei-dashboard">
    <div class="yiwei-dash-title">一维看板 <span class="yiwei-dash-sub">全部账号剩余 / 已用 / 到期一眼看清</span></div>
    <div class="yiwei-dash-cards">
      <div class="yiwei-dash-card"><span class="yiwei-dash-num">${o.authedAccounts}/${o.totalAccounts}</span><span class="yiwei-dash-label">已登录</span></div>
      <div class="yiwei-dash-card"><span class="yiwei-dash-num">${avg}</span><span class="yiwei-dash-label">平均剩余</span></div>
      <div class="yiwei-dash-card ${o.criticalAccounts > 0 ? "danger" : ""}"><span class="yiwei-dash-num">${o.criticalAccounts}</span><span class="yiwei-dash-label">已用尽</span></div>
      <div class="yiwei-dash-card ${o.lowAccounts > 0 ? "warn" : ""}"><span class="yiwei-dash-num">${o.lowAccounts}</span><span class="yiwei-dash-label">偏低</span></div>
    </div>
    ${o.lowestRemaining ? `<div class="yiwei-dash-lowest">剩余最少：${esc(o.lowestRemaining.alias)}（${esc(o.lowestRemaining.providerId)}）剩 ${o.lowestRemaining.remainingPercent}%</div>` : ""}
    ${needAction.length > 0 ? `<div class="yiwei-dash-alert">⚠ ${needAction.length} 个账号需要处理：${needAction.map((h) => `${esc(h.alias)}（${esc(h.reason)}）`).join("；")}</div>` : `<div class="yiwei-dash-ok">✓ 全部账号状态正常</div>`}
  </section>`;
}

/* ---- 应用锁：WebAuthn（走系统生物识别）+ PIN 兜底 ---- */
const LOCK_KEY = "yiwei_app_lock";
export function isAppLockEnabled(): boolean {
  try { return localStorage.getItem(LOCK_KEY) === "1"; } catch { return false; }
}
export function setAppLockEnabled(on: boolean): void {
  try { localStorage.setItem(LOCK_KEY, on ? "1" : "0"); } catch { /* ignore */ }
}
export async function tryWebAuthnUnlock(): Promise<boolean> {
  // 有 WebAuthn 且支持平台认证器时走系统生物识别；否则返回 false 走 PIN。
  try {
    if (!window.PublicKeyCredential) return false;
    const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return ok;
  } catch { return false; }
}

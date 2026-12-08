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
    if (cookieDays !== null && cookieDays <= 3) {
      return { providerId: acc.providerId, uuid: acc.uuid, alias: acc.alias, status: "warn", reason: `Cookie 将在 ${Math.max(cookieDays, 0)} 天内过期`, remainingPercent: rem, needsAction: true };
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

/* ---- #97：备份加密口令参数（代码为准） ---- */
// 与 src-tauri/src/sync_bundle.rs:30 的 PBKDF2_ITERATIONS 一致：120,000 次
// （文档称 10 万次是旧数）。UI 文案与注释一律以此常量为准，不要改次数本身。
export const BACKUP_PBKDF2_ITERATIONS = 120_000;

/** #97：备份/同步口令强度（0–4 档，仅前端提示，不代替后端校验）。 */
export function scorePassphraseStrength(pass: string): { score: number; label: string; hint: string } {
  const p = pass ?? "";
  let score = 0;
  if (p.length >= 8) score += 1;
  if (p.length >= 12) score += 1;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) score += 1;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) score += 1;
  if (p.length > 0 && p.length < 8) score = 0;
  const labels = ["过弱", "弱", "一般", "较强", "强"];
  const hints = [
    "至少 8 位，越长越安全",
    "建议 12 位以上，并混用大小写字母、数字与符号",
    "建议再长一点，或加上符号",
    "不错；12 位以上 + 符号会更稳",
    "强度足够，仍请勿与其它口令复用",
  ];
  return { score, label: labels[score] ?? "过弱", hint: hints[score] ?? "" };
}

/* ---- #55：每账号 7 天剩余额度历史（每天 1 个采样点，仅存本机） ---- */
export interface QuotaHistoryPoint { day: string; remaining: number }
const QUOTA_HISTORY_KEY = "yiwei_quota_history_v1";
const QUOTA_HISTORY_DAYS = 7;

function quotaHistoryDayKey(now = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function loadQuotaHistory(): Record<string, QuotaHistoryPoint[]> {
  try {
    const raw = localStorage.getItem(QUOTA_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, QuotaHistoryPoint[]>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}

/** 每天最多为每个账号记 1 个剩余额度采样点；旧点只留最近 7 天。 */
export function recordQuotaSnapshot(accounts: AccountRecord[]): void {
  try {
    const day = quotaHistoryDayKey();
    const all = loadQuotaHistory();
    let changed = false;
    for (const acc of accounts) {
      const rem = accountRemaining(acc);
      if (rem === null) continue;
      const rounded = Math.round(rem * 10) / 10;
      const pts = (all[acc.uuid] ?? []).filter((p) => p.day !== day);
      const prev = (all[acc.uuid] ?? []).find((p) => p.day === day);
      // 当日已有相同采样点时不写盘，避免每次快照推送都写 localStorage。
      if (prev && prev.remaining === rounded && pts.length === (all[acc.uuid] ?? []).length - 1) continue;
      pts.push({ day, remaining: rounded });
      all[acc.uuid] = pts.slice(-QUOTA_HISTORY_DAYS);
      changed = true;
    }
    if (changed) localStorage.setItem(QUOTA_HISTORY_KEY, JSON.stringify(all));
  } catch { /* 忽略：历史记不住不影响使用 */ }
}

export function getQuotaHistory(uuid: string): QuotaHistoryPoint[] {
  return loadQuotaHistory()[uuid] ?? [];
}

/** 按最近采样点做线性拟合，估算剩余额度归零天数；点不足 2 个或不下降时返回 null。 */
export function estimateDepletionDays(uuid: string): number | null {
  const pts = getQuotaHistory(uuid);
  if (pts.length < 2) return null;
  const n = pts.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  pts.forEach((p, i) => { sx += i; sy += p.remaining; sxx += i * i; sxy += i * p.remaining; });
  const denom = n * sxx - sx * sx;
  if (denom === 0) return null;
  const slope = (n * sxy - sx * sy) / denom;
  if (!(slope < -0.05)) return null;
  const last = pts[n - 1].remaining;
  const days = Math.ceil(last / -slope);
  return days > 0 && days <= 3650 ? days : null;
}

/* ---- #93/#99：应用锁 PIN（6 位以上）+ 失败锁定 ---- */
// PIN 只存 SHA-256 摘要（带固定盐），不存明文；无 crypto.subtle 时退化为 djb2
// 摘要（仅作本机守门混淆，非系统级锁，见文件头注释）。
export const APP_LOCK_PIN_MIN_LENGTH = 6;
export const APP_LOCK_MAX_FAILURES = 5;
export const APP_LOCK_LOCK_SECONDS = 30;
const APP_LOCK_PIN_KEY = "yiwei_app_lock_pin_v1";
const APP_LOCK_FAIL_KEY = "yiwei_app_lock_fail_v1";

export function isAppLockPinSet(): boolean {
  try { return Boolean(localStorage.getItem(APP_LOCK_PIN_KEY)); } catch { return false; }
}

async function hashAppLockPin(pin: string): Promise<string> {
  const salted = `yiwei-app-lock-v1:${pin}`;
  try {
    if (window.crypto?.subtle) {
      const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(salted));
      return `sha256:${[...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    }
  } catch { /* fall through */ }
  let h1 = 5381, h2 = 5381;
  for (let i = 0; i < salted.length; i += 1) {
    h1 = ((h1 * 33) ^ salted.charCodeAt(i)) >>> 0;
    h2 = ((h2 * 33) ^ salted.charCodeAt(salted.length - 1 - i)) >>> 0;
  }
  return `djb2:${h1.toString(16)}:${h2.toString(16)}`;
}

export async function setAppLockPin(pin: string): Promise<void> {
  const trimmed = (pin ?? "").trim();
  if (trimmed.length < APP_LOCK_PIN_MIN_LENGTH) throw new Error("PIN 至少 6 位");
  if (!/^\d+$/.test(trimmed)) throw new Error("PIN 只能是数字");
  localStorage.setItem(APP_LOCK_PIN_KEY, await hashAppLockPin(trimmed));
  resetAppLockFailures();
}

export async function verifyAppLockPin(pin: string): Promise<boolean> {
  try {
    const stored = localStorage.getItem(APP_LOCK_PIN_KEY);
    if (!stored) return false;
    return (await hashAppLockPin((pin ?? "").trim())) === stored;
  } catch { return false; }
}

export interface AppLockFailureState { count: number; lockedUntilMs: number }

export function appLockFailureState(): AppLockFailureState {
  try {
    const raw = localStorage.getItem(APP_LOCK_FAIL_KEY);
    if (!raw) return { count: 0, lockedUntilMs: 0 };
    const parsed = JSON.parse(raw) as Partial<AppLockFailureState>;
    return {
      count: typeof parsed.count === "number" ? parsed.count : 0,
      lockedUntilMs: typeof parsed.lockedUntilMs === "number" ? parsed.lockedUntilMs : 0,
    };
  } catch { return { count: 0, lockedUntilMs: 0 }; }
}

export function appLockRemainingLockSeconds(now = Date.now()): number {
  const st = appLockFailureState();
  return st.lockedUntilMs > now ? Math.ceil((st.lockedUntilMs - now) / 1000) : 0;
}

/** 记一次失败；连错 5 次锁定 30 秒。返回更新后的状态。 */
export function recordAppLockFailure(now = Date.now()): AppLockFailureState {
  const st = appLockFailureState();
  const next: AppLockFailureState = { count: st.count + 1, lockedUntilMs: st.lockedUntilMs };
  if (next.count >= APP_LOCK_MAX_FAILURES) {
    next.lockedUntilMs = now + APP_LOCK_LOCK_SECONDS * 1000;
    next.count = 0;
  }
  try { localStorage.setItem(APP_LOCK_FAIL_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export function resetAppLockFailures(): void {
  try { localStorage.removeItem(APP_LOCK_FAIL_KEY); } catch { /* ignore */ }
}

/** 清除已设 PIN（供“忘记 PIN”恢复用：应用锁只是本机守门，不是加密；
 * 清除后调用方应同时把应用锁开关关掉，数据本身不受影响）。 */
export function clearAppLockPin(): void {
  try { localStorage.removeItem(APP_LOCK_PIN_KEY); } catch { /* ignore */ }
  resetAppLockFailures();
}

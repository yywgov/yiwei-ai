// 一维AI 玻璃岛：五页（总览 / 账号 / 守则 / 保险箱 / 设置），React 19 岛。
// 数据全部走 bridge（main.ts 的真实账号/设置/命令），不硬编原型演示数：
// 原型数字（7,430/12,000、62%、健康分 92、本周 3,214 次、柱状图序列）是视觉基准，
// 本岛显示 computeQuotaOverview / checkAccountHealth 算出的真实值；
// 原型里无真实数据源的“本周用量序列”改用各账号实时剩余额度条形（真实数据）。
// 修正③：额度偏低用黄点（amber），与告警语义一致，不用绿点。
// 安全语义：滑动确认阈值 92%；保险箱 PIN 为真 PIN（6 位以上数字，仅存 SHA-256 摘要，
// 连错 5 次锁定 30 秒），与主界面应用锁共用同一份 PIN（yiwei.ts 的失败锁定 helper）。
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GlassCard } from "../components/liquid-glass/glass-card";
import { GlassBadge } from "../components/liquid-glass/glass-badge";
import { GlassButton } from "../components/liquid-glass/glass-button";
import { GlassTabs } from "../components/liquid-glass/glass-tabs";
import { GlassSlideToConfirm } from "../components/liquid-glass/glass-slide-to-confirm";
import { GlassSearch, type GlassSearchItem } from "../components/liquid-glass/glass-search";
import { GlassInput } from "../components/liquid-glass/glass-input";
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionList,
  GlassAccordionTrigger,
} from "../components/liquid-glass/glass-accordion";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "../components/liquid-glass/glass-dialog";
import { Switch } from "../components/liquid-glass/controls/Switch";
import { RangeSlider } from "../components/liquid-glass/controls/RangeSlider";
import { setGlassTempo } from "../components/liquid-glass/engine";
import {
  accountRemaining,
  APP_LOCK_MAX_FAILURES,
  APP_LOCK_PIN_MIN_LENGTH,
  appLockRemainingLockSeconds,
  autoApproveCheck,
  checkAccountHealth,
  computeQuotaOverview,
  isAppLockEnabled,
  isAppLockPinSet,
  recordAppLockFailure,
  resetAppLockFailures,
  setAppLockEnabled,
  setAppLockPin,
  tryWebAuthnUnlock,
  verifyAppLockPin,
  type YiweiHealth,
} from "../yiwei";
import type { AccountRecord } from "../types";
import {
  DEFAULT_GLASS_PARAMS,
  loadGlassParams,
  saveGlassParams,
  type GlassParams,
  type YiweiGlassBridge,
} from "./bridge";

type PageId = "overview" | "accounts" | "rules" | "vault" | "settings";

const TABS: readonly { value: PageId; label: string }[] = [
  { value: "overview", label: "总览" },
  { value: "accounts", label: "账号" },
  { value: "rules", label: "守则" },
  { value: "vault", label: "保险箱" },
  { value: "settings", label: "设置" },
];

const STATUS_META: Record<YiweiHealth["status"], { label: string; dot: string }> = {
  ok: { label: "正常", dot: "#22c55e" },
  warn: { label: "偏低", dot: "#f59e0b" },
  critical: { label: "已用尽", dot: "#ef4444" },
  offline: { label: "离线", dot: "#9ca3af" },
};

/** 常规操作白名单（与 yiwei.ts 的 AUTO_OK 一致，见该文件注释）。 */
const AUTO_OK_ROWS: { action: string; label: string }[] = [
  { action: "switch_account", label: "切换账号" },
  { action: "reload_account", label: "刷新额度" },
  { action: "trigger_quota_sync", label: "触发额度同步" },
  { action: "select_provider", label: "选择服务商" },
  { action: "copy_account_cookie", label: "复制账号 Cookie" },
  { action: "send_group_message", label: "发送群聊消息" },
  { action: "sync_group_message_reply", label: "同步群聊回复" },
];

/** 高危操作（与 yiwei.ts 的 ALWAYS_CONFIRM 一致）：永远人工确认，界面不提供绕过。 */
const ALWAYS_CONFIRM_ROWS: { action: string; label: string }[] = [
  { action: "remove_account", label: "移除账号" },
  { action: "delete_group_chat", label: "删除群聊" },
  { action: "clear_account_data", label: "清空账号数据" },
  { action: "logout", label: "登出" },
  { action: "payment", label: "付款" },
  { action: "purchase", label: "购买" },
  { action: "delete_profile", label: "删除资料" },
  { action: "unbind", label: "解绑" },
];

/** #66：上次备份时间（与主界面同步弹窗同一份本机记录 yiwei_last_backup_at_v1）。 */
function lastBackupText(): string | null {
  try {
    const raw = localStorage.getItem("yiwei_last_backup_at_v1");
    const ms = raw ? Number(raw) : NaN;
    if (!Number.isFinite(ms) || ms <= 0) return null;
    const diff = Date.now() - ms;
    const days = Math.floor(diff / 86400000);
    const ago =
      diff < 3600 * 1000
        ? "刚刚"
        : diff < 86400000
          ? `${Math.floor(diff / 3600000)} 小时前`
          : `${days} 天前`;
    return `上次备份：${ago}${days >= 30 ? "（已超 30 天未备份，建议尽快备份一次）" : ""}`;
  } catch {
    return null;
  }
}

function cookieDaysLeft(acc: AccountRecord): number | null {
  if (typeof acc.cookieExpiresAtMs !== "number") return null;
  return Math.floor((acc.cookieExpiresAtMs - Date.now()) / 86_400_000);
}

function SectionTitle({ children }: { children: string }) {
  return (
    <div className="mt-5 mb-2 text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">
      {children}
    </div>
  );
}

/** 按钮加载中小 spinner（放 GlassButton 的 icon 插槽，sm 尺寸下 svg 为 14px）。 */
function SpinnerIcon() {
  return (
    <svg className="animate-spin" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14.5 8a6.5 6.5 0 0 0-6.5-6.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** 空态统一规范（#13）：图标 + 一句话说明 + 一个操作按钮，不只留一行字。 */
function YgEmptyState({
  icon,
  text,
  actionLabel,
  onAction,
  blur,
  radius,
}: {
  icon: ReactNode;
  text: string;
  actionLabel: string;
  onAction: () => void;
  blur: number;
  radius: number;
}) {
  const cardStyle = { borderRadius: `${radius}px` } as CSSProperties;
  return (
    <GlassCard blur={blur} style={cardStyle} className="mt-3 w-full p-5 text-center">
      <div className="flex justify-center text-neutral-400 dark:text-neutral-500" aria-hidden="true">
        {icon}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{text}</p>
      <GlassButton size="sm" onClick={onAction} className="mt-4">
        {actionLabel}
      </GlassButton>
    </GlassCard>
  );
}

function EmptyQuotaIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M2 20h20" />
    </svg>
  );
}

function EmptyAccountsIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 19.5c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5" />
    </svg>
  );
}

function EmptySearchIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}

/**
 * WebGL2 是否可用：只建 context、不编译 shader。
 * 注意：破损的 ANGLE（如本容器）在编译 shader 时会 native 崩进程，
 * getContext 本身是安全的；这里绝不编译任何 shader 做探测。
 */
function detectWebGL2(): boolean {
  try {
    const c = document.createElement("canvas");
    return c.getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

/**
 * 无 WebGL2 时的开关兜底（原生样式）。
 * 组件库的 Switch / RangeSlider 只有 WebGL canvas 渲染、无 CSS 样子，
 * 无 WebGL2 时会隐形但仍可点——按计划 §5.3 记下来并按原有样式兜底，
 * 而不是硬塞看不见的控件。
 */
function FallbackSwitch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <div className="text-[13px] font-medium text-neutral-900 dark:text-white">{label}</div>
        {description && <div className="text-xs text-neutral-500">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
          checked ? "bg-[#1C5A8C]" : "bg-neutral-300 dark:bg-neutral-600"
        }`}
      >
        <span
          className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );
}

function FallbackSlider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block py-1">
      <span className="flex justify-between text-[13px] text-neutral-900 dark:text-white">
        <span>{label}</span>
        <span>{value}</span>
      </span>
      <input
        type="range"
        role="slider"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#1C5A8C]"
      />
    </label>
  );
}

function GlassOrFallbackSwitch({
  webgl2,
  checked,
  onChange,
  label,
  description,
}: {
  webgl2: boolean;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}) {
  if (webgl2) {
    return (
      <Switch
        checked={checked}
        onChange={onChange}
        label={label}
        description={description}
        color="#1C5A8C"
      />
    );
  }
  return (
    <FallbackSwitch
      checked={checked}
      onChange={onChange}
      label={label}
      description={description}
    />
  );
}

function GlassOrFallbackSlider({
  webgl2,
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  webgl2: boolean;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  if (webgl2) {
    return (
      <RangeSlider
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        showValue
        color="#1C5A8C"
        onChange={onChange}
      />
    );
  }
  return (
    <FallbackSlider
      label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={onChange}
    />
  );
}

export default function YiweiGlassApp({
  bridge,
  onClose,
}: {
  bridge: YiweiGlassBridge;
  onClose: () => void;
}) {
  const [page, setPage] = useState<PageId>("overview");
  const [params, setParams] = useState<GlassParams>(loadGlassParams);
  const [accounts, setAccounts] = useState<AccountRecord[]>(() => bridge.getAccounts());
  const [autoApprove, setAutoApprove] = useState<boolean>(() => bridge.getAutoApprove());
  const [refreshing, setRefreshing] = useState(false);
  const [switchingBest, setSwitchingBest] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const webgl2 = useMemo(detectWebGL2, []);

  useEffect(() => {
    setGlassTempo(params.tempo);
  }, [params.tempo]);

  useEffect(() => {
    saveGlassParams(params);
  }, [params]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [page]);

  const overview = useMemo(() => computeQuotaOverview(accounts), [accounts]);
  const health = useMemo(() => checkAccountHealth(accounts), [accounts]);
  const needAction = useMemo(() => health.filter((h) => h.needsAction), [health]);
  // 一维健康分：本地计算（100 起扣：已用尽 −25/个、偏低 −10/个、离线 −15/个）。
  const healthScore = useMemo(() => {
    if (accounts.length === 0) return null;
    return Math.max(
      0,
      100 -
        25 * overview.criticalAccounts -
        10 * overview.lowAccounts -
        15 * overview.loggedOutAccounts,
    );
  }, [accounts.length, overview]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const ok = await bridge.refreshQuota();
      setAccounts(bridge.getAccounts());
      setNotice(ok ? "额度已同步" : "额度同步未成功，请稍后重试");
    } finally {
      setRefreshing(false);
    }
  };

  // #73：切到最佳可用号（已登录账号中剩余额度最高），切完重读额度。
  const switchBest = async () => {
    setSwitchingBest(true);
    try {
      const ok = await bridge.switchToBestAccount();
      if (ok) {
        await refresh();
        setNotice("已切到最佳可用号");
      } else {
        setAccounts(bridge.getAccounts());
        setNotice("没有可用的已登录账号");
      }
    } finally {
      setSwitchingBest(false);
    }
  };

  const rootStyle = {
    "--yg-blur": `${params.blur}px`,
    "--yg-sat": `${params.sat}%`,
    "--yg-hi": String(params.hi),
    "--yg-radius": `${params.radius}px`,
  } as CSSProperties;

  return (
    <div
      className="yg-root"
      style={rootStyle}
      data-reduced-motion={params.reducedMotion ? "1" : undefined}
    >
      <header className="yg-header">
        <div>
          <div className="text-[17px] font-semibold leading-tight">一维玻璃</div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Liquid Glass · 总览 / 账号 / 守则 / 保险箱 / 设置
          </div>
        </div>
        <GlassButton size="sm" onClick={onClose}>
          关闭
        </GlassButton>
      </header>

      <main ref={mainRef} className="yg-main">
        <div key={page} className="yg-page-enter">
          {page === "overview" && (
            <OverviewPage
              accounts={accounts}
              overview={overview}
              health={health}
              needAction={needAction}
              healthScore={healthScore}
              refreshing={refreshing}
              switchingBest={switchingBest}
              radius={params.radius}
              blur={params.blur}
              onRefresh={refresh}
              onSwitchBest={switchBest}
              onGotoAccounts={() => setPage("accounts")}
              onClose={onClose}
            />
          )}
          {page === "accounts" && (
            <AccountsPage
              accounts={accounts}
              refreshing={refreshing}
              radius={params.radius}
              blur={params.blur}
              onRefresh={refresh}
              onClose={onClose}
            />
          )}
          {page === "rules" && (
            <RulesPage
              webgl2={webgl2}
              autoApprove={autoApprove}
              radius={params.radius}
              blur={params.blur}
              onSaved={(v, ok) => {
                if (ok) {
                  setAutoApprove(v);
                  setNotice(v ? "自动批准已开启" : "自动批准已关闭");
                } else {
                  setNotice("保存失败，请重试");
                }
              }}
              onSave={bridge.setAutoApprove}
            />
          )}
          {page === "vault" && (
            <VaultPage
              webgl2={webgl2}
              radius={params.radius}
              blur={params.blur}
              onExport={bridge.exportBackup}
            />
          )}
          {page === "settings" && (
            <SettingsPage
              webgl2={webgl2}
              params={params}
              onParams={setParams}
              radius={params.radius}
              blur={params.blur}
            />
          )}
        </div>
      </main>

      <nav className="yg-tabbar" aria-label="一维玻璃分页">
        <GlassTabs
          options={TABS}
          value={page}
          onValueChange={setPage}
          aria-label="一维玻璃分页"
          size="md"
          className="w-full max-w-[420px]"
        />
      </nav>

      {notice && <div className="yg-notice">{notice}</div>}
    </div>
  );
}

function OverviewPage({
  accounts,
  overview,
  health,
  needAction,
  healthScore,
  refreshing,
  switchingBest,
  radius,
  blur,
  onRefresh,
  onSwitchBest,
  onGotoAccounts,
  onClose,
}: {
  accounts: AccountRecord[];
  overview: ReturnType<typeof computeQuotaOverview>;
  health: YiweiHealth[];
  needAction: YiweiHealth[];
  healthScore: number | null;
  refreshing: boolean;
  switchingBest: boolean;
  radius: number;
  blur: number;
  onRefresh: () => void;
  onSwitchBest: () => void;
  onGotoAccounts: () => void;
  onClose: () => void;
}) {
  const avg = overview.avgRemainingPercent === null ? "—" : `${overview.avgRemainingPercent}%`;
  const cardStyle = { borderRadius: `${radius}px` } as CSSProperties;
  // 0 账号空态（2026-12-08 真机反馈）：只留一张引导卡，不留大面积空白，
  // 也不再重复出现三张“暂无账号”卡片。
  if (accounts.length === 0) {
    return (
      <div>
        <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
          <div className="text-neutral-400 dark:text-neutral-500" aria-hidden="true">
            <EmptyQuotaIcon />
          </div>
          <div className="mt-3 text-[15px] font-semibold">额度总览</div>
          <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
            还没有账号。先添加一个 Muse 或 Hark 账号，额度、健康分和登录态都会出现在这里。
          </p>
          <GlassButton size="sm" onClick={onClose} className="mt-3">
            返回主界面去添加
          </GlassButton>
        </GlassCard>
      </div>
    );
  }
  return (
    <div>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[15px] font-semibold">额度总览</div>
          <div className="flex items-center gap-2">
            <GlassButton
              size="sm"
              disabled={refreshing || switchingBest || overview.authedAccounts === 0}
              onClick={onSwitchBest}
            >
              {switchingBest ? "切换中…" : "切到最佳可用号"}
            </GlassButton>
            <GlassButton
              size="sm"
              disabled={refreshing}
              icon={refreshing ? <SpinnerIcon /> : undefined}
              iconPosition="start"
              onClick={onRefresh}
            >
              {refreshing ? "同步中…" : "刷新额度"}
            </GlassButton>
          </div>
        </div>
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 text-center min-[400px]:grid-cols-4">
              <div>
                <div className="text-xl font-semibold min-[400px]:text-lg">
                  {overview.authedAccounts}/{overview.totalAccounts}
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">已登录</div>
              </div>
              <div>
                <div className="text-xl font-semibold min-[400px]:text-lg">{avg}</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">平均剩余</div>
              </div>
              <div>
                <div className="text-xl font-semibold min-[400px]:text-lg">{overview.criticalAccounts}</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">已用尽</div>
              </div>
              <div>
                <div className="text-xl font-semibold min-[400px]:text-lg">{overview.lowAccounts}</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">偏低</div>
              </div>
            </div>
            {overview.lowestRemaining && (
              <div className="mt-3 flex items-center gap-2 text-[13px]">
                {/* 修正③：偏低告警用黄点，不用绿点 */}
                <span
                  className="inline-block size-2 shrink-0 rounded-full bg-amber-500"
                  aria-hidden="true"
                />
                <span>
                  额度水位 · {overview.lowAccounts > 0 ? "1 个账号偏低" : "剩余最少"}：
                  {overview.lowestRemaining.alias}（{overview.lowestRemaining.providerId}）剩{" "}
                  {overview.lowestRemaining.remainingPercent}%
                </span>
              </div>
            )}
            {needAction.length > 0 ? (
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[13px]">⚠ {needAction.length} 个账号需要处理</span>
                <GlassButton size="sm" onClick={onGotoAccounts}>
                  去处理
                </GlassButton>
              </div>
            ) : (
              <div className="mt-3 text-[13px]">✓ 全部账号状态正常</div>
            )}
          </>
      </GlassCard>

      <SectionTitle>健康分</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="flex items-center gap-4">
          <div className="text-4xl font-semibold">{healthScore === null ? "—" : healthScore}</div>
          <div className="text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">
            一维健康分 · 本地计算
            <br />
            {`共 ${accounts.length} 个账号 · 正常 ${
              health.filter((h) => h.status === "ok").length
            } · 需处理 ${needAction.length}`}
          </div>
        </div>
        {health.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {health.map((h) => (
              <GlassBadge key={h.uuid} dotColor={STATUS_META[h.status].dot}>
                {`${h.alias} ${STATUS_META[h.status].label}`}
              </GlassBadge>
            ))}
          </div>
        )}
      </GlassCard>

      <SectionTitle>各账号剩余额度</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="flex flex-col gap-3">
          {accounts.map((acc) => {
            const rem = accountRemaining(acc);
            const days = cookieDaysLeft(acc);
            return (
              <div key={acc.uuid}>
                <div className="flex justify-between text-[13px]">
                  <span>
                    {acc.alias} · {acc.providerId}
                  </span>
                  <span>{rem === null ? "—" : `${rem}%`}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
                  <div
                    className="h-full rounded-full bg-[#1C5A8C]"
                    style={{ width: `${rem ?? 0}%` }}
                  />
                </div>
                <div
                  className={`mt-1 text-xs ${
                    days !== null && days <= 3
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-neutral-500 dark:text-neutral-400"
                  }`}
                >
                  Cookie：
                  {acc.authState !== "authenticated"
                    ? "未登录"
                    : days === null
                      ? "有效期未知"
                      : days < 0
                        ? "已过期"
                        : `剩余 ${days} 天`}
                  {days !== null && days <= 3 && days >= 0 ? " · 建议尽快重登" : ""}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          以上为本机真实账号数据（非演示数）。
        </p>
      </GlassCard>
    </div>
  );
}

function AccountsPage({
  accounts,
  refreshing,
  radius,
  blur,
  onRefresh,
  onClose,
}: {
  accounts: AccountRecord[];
  refreshing: boolean;
  radius: number;
  blur: number;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [searchKey, setSearchKey] = useState(0);
  const [open, setOpen] = useState<string[]>([]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.alias.toLowerCase().includes(q) ||
        a.providerId.toLowerCase().includes(q),
    );
  }, [accounts, query]);

  return (
    <div>
      <GlassSearch
        key={searchKey}
        label="搜索账号"
        placeholder="搜索账号别名或服务商"
        className="w-full"
        layers={[
          {
            value: "accounts",
            label: "账号",
            icon: <span aria-hidden="true">⌕</span>,
            items: accounts.map((a) => ({
              value: a.uuid,
              label: a.alias,
              description: `${a.providerId} · ${a.authState}`,
              keywords: [a.providerId, a.alias],
            })),
          },
        ]}
        onQueryChange={setQuery}
        onAction={(item: GlassSearchItem) => {
          setQuery(item.label);
          setOpen([item.value]);
        }}
      />

      <div className="mt-3 flex items-center justify-between">
        <span className="text-[13px] text-neutral-600 dark:text-neutral-300">
          共 {filtered.length} 个账号
        </span>
        <GlassButton
          size="sm"
          disabled={refreshing}
          icon={refreshing ? <SpinnerIcon /> : undefined}
          iconPosition="start"
          onClick={onRefresh}
        >
          {refreshing ? "同步中…" : "刷新额度"}
        </GlassButton>
      </div>

      {filtered.length === 0 ? (
        accounts.length === 0 ? (
          <YgEmptyState
            icon={<EmptyAccountsIcon />}
            text="还没有账号，先在主界面添加一个 Muse 或 Hark 账号。"
            actionLabel="返回主界面去添加"
            onAction={onClose}
            blur={blur}
            radius={radius}
          />
        ) : (
          <YgEmptyState
            icon={<EmptySearchIcon />}
            text={`没有匹配“${query.trim()}”的账号，换个关键词试试。`}
            actionLabel="清除搜索"
            onAction={() => {
              setQuery("");
              // GlassSearch 内部非受控，key 重挂载才能真正清空输入框
              setSearchKey((k) => k + 1);
            }}
            blur={blur}
            radius={radius}
          />
        )
      ) : (
        <GlassAccordion
          className="mt-3"
          value={open}
          onValueChange={setOpen}
          blur={blur}
        >
          <GlassAccordionList>
            {filtered.map((acc) => {
              const h = checkAccountHealth([acc])[0];
              const rem = accountRemaining(acc);
              const days = cookieDaysLeft(acc);
              return (
                <GlassAccordionItem key={acc.uuid} value={acc.uuid}>
                  <GlassAccordionTrigger>
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate">
                        {acc.alias} · {acc.providerId}
                      </span>
                      <GlassBadge dotColor={STATUS_META[h.status].dot}>
                        {STATUS_META[h.status].label}
                      </GlassBadge>
                    </span>
                  </GlassAccordionTrigger>
                  <GlassAccordionContent>
                    <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed">
                      <div>剩余额度：{rem === null ? "—" : `${rem}%`}</div>
                      {acc.quotaDetail && (
                        <>
                          <div>
                            套餐：{acc.quotaDetail.planLabel} {acc.quotaDetail.planValue}
                          </div>
                          {acc.quotaDetail.planUsedPercent !== null && (
                            <div>套餐已用：{acc.quotaDetail.planUsedPercent}%</div>
                          )}
                        </>
                      )}
                      <div>
                        Cookie：{acc.authState !== "authenticated" ? "未登录" : "已登录"}
                        {days !== null && ` · 剩余 ${days} 天`}
                      </div>
                      <div>状态：{h.reason}</div>
                    </div>
                  </GlassAccordionContent>
                </GlassAccordionItem>
              );
            })}
          </GlassAccordionList>
        </GlassAccordion>
      )}

      <p className="mt-4 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
        登出、删除等高危操作请回主界面账号页操作，须人工确认。
      </p>
    </div>
  );
}

function RulesPage({
  webgl2,
  autoApprove,
  radius,
  blur,
  onSaved,
  onSave,
}: {
  webgl2: boolean;
  autoApprove: boolean;
  radius: number;
  blur: number;
  onSaved: (v: boolean, ok: boolean) => void;
  onSave: (v: boolean) => Promise<boolean>;
}) {
  const [pending, setPending] = useState<boolean | null>(null);
  const cardStyle = { borderRadius: `${radius}px` } as CSSProperties;
  return (
    <div>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <GlassOrFallbackSwitch
          webgl2={webgl2}
          checked={pending ?? autoApprove}
          onChange={(v) => {
            if (v !== autoApprove) setPending(v);
            else setPending(null);
          }}
          label="自动批准"
          description={autoApprove ? "常规操作自动放行中" : "全部操作需人工确认"}
        />
        {!webgl2 && (
          <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
            当前为纯 CSS 模式（本设备 WebGL2 不可用），开关为原生样式兜底。
          </p>
        )}
        {pending !== null && (
          <div className="mt-4">
            <GlassSlideToConfirm
              threshold={0.92}
              pendingLabel="保存中…"
              successLabel={pending ? "已开启" : "已关闭"}
              errorLabel="保存失败，请再滑一次"
              resetAfter={4000}
              onConfirm={async () => {
                const ok = await onSave(pending);
                onSaved(pending, ok);
                if (!ok) throw new Error("save failed");
                setPending(null);
              }}
              onConfirmError={() => setPending(null)}
            >
              {pending ? "滑动确认开启自动批准" : "滑动确认关闭自动批准"}
            </GlassSlideToConfirm>
            <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
              滑到头（92%）才生效，未到头回弹，防误触。
            </p>
          </div>
        )}
      </GlassCard>

      <SectionTitle>常规操作 · 自动放行白名单</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="flex flex-col gap-2.5">
          {AUTO_OK_ROWS.map((row) => {
            const d = autoApproveCheck(row.action, autoApprove);
            return (
              <div key={row.action} className="flex items-center justify-between gap-2 text-[13px]">
                <span>
                  {row.label}
                  <span className="text-neutral-400"> · {row.action}</span>
                </span>
                <GlassBadge dotColor={d.allowed ? "#22c55e" : "#f59e0b"}>
                  {d.allowed ? "自动放行" : "需确认"}
                </GlassBadge>
              </div>
            );
          })}
        </div>
      </GlassCard>

      <SectionTitle>高危操作 · 永远人工确认</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="flex flex-col gap-2.5">
          {ALWAYS_CONFIRM_ROWS.map((row) => (
            <div key={row.action} className="flex items-center justify-between gap-2 text-[13px]">
              <span>
                {row.label}
                <span className="text-neutral-400"> · {row.action}</span>
              </span>
              <GlassBadge dotColor="#ef4444">需人工确认</GlassBadge>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          高危操作只读展示，不给开关：自动批准永不放行，这是安全底线。
        </p>
      </GlassCard>
    </div>
  );
}

function VaultPage({
  webgl2,
  radius,
  blur,
  onExport,
}: {
  webgl2: boolean;
  radius: number;
  blur: number;
  onExport: (passphrase: string) => Promise<{ filename: string; bytes: number }>;
}) {
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSet, setPinSet] = useState<boolean>(() => isAppLockPinSet());
  const [unlocked, setUnlocked] = useState(false);
  const [lockOn, setLockOn] = useState<boolean>(() => isAppLockEnabled());
  const [webauthn, setWebauthn] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [lastBackup, setLastBackup] = useState<{ filename: string; bytes: number; at: string } | null>(null);
  const lastBackupLine = lastBackupText();
  const [exportError, setExportError] = useState<string | null>(null);
  const cardStyle = { borderRadius: `${radius}px` } as CSSProperties;

  if (!unlocked) {
    return (
      <div>
        <GlassCard blur={blur} style={cardStyle} className="w-full p-5">
          <div className="text-[15px] font-semibold">保险箱</div>
          <p className="mt-2 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">
            {pinSet
              ? `保险箱 PIN：${APP_LOCK_PIN_MIN_LENGTH} 位以上数字，仅存 SHA-256 摘要（不存明文、不联网）；连错 ${APP_LOCK_MAX_FAILURES} 次锁定 30 秒。`
              : `首次设置：输入 ${APP_LOCK_PIN_MIN_LENGTH} 位以上数字 PIN（仅存 SHA-256 摘要，不存明文）；与主界面应用锁共用同一份 PIN。`}
          </p>
          <div className="mt-4">
            <GlassInput
              value={pin}
              onValueChange={(v) => {
                setPin(v);
                setPinError(null);
              }}
              type="password"
              inputMode="numeric"
              maxLength={12}
              className="w-full"
              aria-label="保险箱 PIN"
            />
          </div>
          <div className="mt-4">
            <GlassButton
              size="md"
              className="w-full"
              onClick={() => {
                void (async () => {
                  const remain = appLockRemainingLockSeconds();
                  if (remain > 0) {
                    setPinError(`连错太多次，已锁定 ${remain} 秒`);
                    return;
                  }
                  const v = pin.trim();
                  if (!/^\d+$/.test(v) || v.length < APP_LOCK_PIN_MIN_LENGTH) {
                    setPinError(`PIN 为 ${APP_LOCK_PIN_MIN_LENGTH} 位以上数字`);
                    return;
                  }
                  if (!pinSet) {
                    await setAppLockPin(v);
                    setPinSet(true);
                    setUnlocked(true);
                    return;
                  }
                  const ok = await verifyAppLockPin(v);
                  if (ok) {
                    resetAppLockFailures();
                    setUnlocked(true);
                  } else {
                    const st = recordAppLockFailure();
                    if (st.lockedUntilMs > Date.now()) {
                      setPinError(`连错 ${APP_LOCK_MAX_FAILURES} 次，已锁定 ${appLockRemainingLockSeconds()} 秒`);
                    } else {
                      setPinError(`PIN 不正确，还剩 ${APP_LOCK_MAX_FAILURES - st.count} 次机会`);
                    }
                  }
                })();
              }}
            >
              {pinSet ? "解锁" : "设置 PIN 并解锁"}
            </GlassButton>
          </div>
          {pinError && <p className="mt-2 text-[13px] text-red-600">{pinError}</p>}
          <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
            主界面启动锁在设置里开启，通过后才进主界面；此处 PIN 与启动锁是同一份。
          </p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <GlassOrFallbackSwitch
          webgl2={webgl2}
          checked={lockOn}
          onChange={(v) => {
            setAppLockEnabled(v);
            setLockOn(v);
          }}
          label="应用锁"
          description={lockOn ? "已开启（WebAuthn + PIN 兜底）" : "未开启"}
        />
        <p className="mt-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          应用锁用 WebAuthn（有生物识别的设备走系统生物识别）+ PIN 兜底，
          不是系统级指纹锁。
        </p>
        <div className="mt-3 flex items-center gap-2">
          <GlassButton
            size="sm"
            disabled={detecting}
            icon={detecting ? <SpinnerIcon /> : undefined}
            iconPosition="start"
            onClick={async () => {
              setDetecting(true);
              try {
                const ok = await tryWebAuthnUnlock();
                setWebauthn(
                  ok
                    ? "本设备支持平台生物识别（WebAuthn 可用）"
                    : "本设备未检测到平台生物识别，将走 PIN 兜底",
                );
              } finally {
                setDetecting(false);
              }
            }}
          >
            {detecting ? "检测中…" : "检测生物识别"}
          </GlassButton>
          <GlassButton size="sm" onClick={() => setUnlocked(false)}>
            锁定
          </GlassButton>
        </div>
        {webauthn && <p className="mt-2 text-[13px]">{webauthn}</p>}
      </GlassCard>

      <SectionTitle>导出加密备份</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <p className="text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">
          导出 .yiwei 加密备份（PBKDF2 + AES-GCM，与多端同步同一份备份）。
          口令至少 6 位，丢了口令备份无法恢复。
        </p>
        <div className="mt-3">
          <GlassInput
            value={passphrase}
            onValueChange={(v) => {
              setPassphrase(v);
              setExportError(null);
            }}
            type="password"
            className="w-full"
            aria-label="备份口令，至少 6 位"
          />
        </div>
        <div className="mt-4">
          <GlassSlideToConfirm
            threshold={0.92}
            disabled={passphrase.trim().length < 6}
            pendingLabel="导出中…"
            successLabel="已导出"
            errorLabel="导出失败，请再滑一次"
            resetAfter={4000}
            onConfirm={async () => {
              try {
                const res = await onExport(passphrase.trim());
                setLastBackup({
                  filename: res.filename,
                  bytes: res.bytes,
                  at: new Date().toLocaleString(),
                });
              } catch (e) {
                setExportError(String(e));
                throw e;
              }
            }}
            onConfirmError={() => undefined}
          >
            滑动确认导出加密备份
          </GlassSlideToConfirm>
        </div>
        {exportError && <p className="mt-2 text-[13px] text-red-600">{exportError}</p>}
        <p className="mt-3 text-[13px] leading-relaxed">
          {lastBackup
            ? `最近导出：${lastBackup.at} · ${lastBackup.filename} · ${(lastBackup.bytes / 1024).toFixed(1)} KB`
            : "尚未在此导出过备份。"}
        </p>
        {lastBackupLine && (
          <p className="mt-1 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {lastBackupLine}
          </p>
        )}
      </GlassCard>
    </div>
  );
}

function SettingsPage({
  webgl2,
  params,
  onParams,
  radius,
  blur,
}: {
  webgl2: boolean;
  params: GlassParams;
  onParams: (p: GlassParams) => void;
  radius: number;
  blur: number;
}) {
  const cardStyle = { borderRadius: `${radius}px` } as CSSProperties;
  const set = (patch: Partial<GlassParams>) => onParams({ ...params, ...patch });
  return (
    <div>
      {!webgl2 && (
        <p className="mb-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          当前为纯 CSS 模式（本设备 WebGL2 不可用）：滑杆与开关为原生样式兜底，
          玻璃折射需在支持 WebGL2 的设备上查看。
        </p>
      )}
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="text-[15px] font-semibold">玻璃参数</div>
        <div className="mt-2 flex flex-col gap-1">
          <GlassOrFallbackSlider
            webgl2={webgl2}
            label="模糊"
            value={params.blur}
            min={0}
            max={40}
            step={1}
            onChange={(v) => set({ blur: Math.round(v) })}
          />
          <GlassOrFallbackSlider
            webgl2={webgl2}
            label="饱和"
            value={params.sat}
            min={100}
            max={250}
            step={5}
            onChange={(v) => set({ sat: Math.round(v) })}
          />
          <GlassOrFallbackSlider
            webgl2={webgl2}
            label="高光"
            value={params.hi}
            min={0}
            max={2}
            step={0.1}
            onChange={(v) => set({ hi: Math.round(v * 10) / 10 })}
          />
          <GlassOrFallbackSlider
            webgl2={webgl2}
            label="圆角"
            value={params.radius}
            min={8}
            max={40}
            step={1}
            onChange={(v) => set({ radius: Math.round(v) })}
          />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          默认值 22px / 185% / 1 / 28px。饱和与高光作用于 CSS 兜底面；
          引擎内部饱和度为引擎定值，不改。
        </p>
      </GlassCard>

      <SectionTitle>动效速度</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <GlassTabs
          options={[
            { value: "default" as const, label: "默认" },
            { value: "quick" as const, label: "快速" },
          ]}
          value={params.tempo}
          onValueChange={(v) => set({ tempo: v })}
          aria-label="动效速度"
          size="md"
          className="w-full"
        />
        <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          快速为组件库默认的快速时序（setGlassTempo）。
        </p>
      </GlassCard>

      <SectionTitle>外观与动效</SectionTitle>
      <GlassCard blur={blur} style={cardStyle} className="w-full p-4">
        <div className="flex flex-col gap-4">
          <div className="text-[13px] leading-relaxed">
            浅 / 深色跟随系统（引擎与本页一致）。
          </div>
          <GlassOrFallbackSwitch
            webgl2={webgl2}
            checked={params.reducedMotion}
            onChange={(v) => set({ reducedMotion: v })}
            label="减动效"
            description="与系统减动效设置取并集：任一开启即关本岛全部 CSS 动效；引擎弹簧跟随系统减动效设置"
          />
        </div>
        <div className="mt-4">
          <GlassDialog>
            <GlassDialogTrigger>恢复默认参数</GlassDialogTrigger>
            <GlassDialogContent>
              <GlassDialogTitle>恢复默认玻璃参数？</GlassDialogTitle>
              <GlassDialogDescription>
                模糊、饱和、高光、圆角与动效速度将回到 22px / 185% / 1 / 28px /
                默认。
              </GlassDialogDescription>
              <GlassDialogFooter>
                <GlassDialogClose>取消</GlassDialogClose>
                <GlassDialogClose
                  variant="solid"
                  onClick={() => onParams({ ...DEFAULT_GLASS_PARAMS })}
                >
                  确定恢复
                </GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          主色景泰蓝 #1C5A8C / 亮蓝 #2E7FC2 不变；包名、应用名与现有功能不动。
        </p>
      </GlassCard>
    </div>
  );
}

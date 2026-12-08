// 一维AI 玻璃岛与主应用（main.ts）之间的桥。
// 岛内只调这里声明的回调，不直接碰 main.ts 的 state / snapshot / invoke，
// 保持 main.ts 其余逻辑不动；真实数据（账号、额度、守则、备份）全部走桥。
import type { AccountRecord } from "../types";

export interface YiweiGlassBridge {
  /** 当前账号快照（读 main.ts 的 snapshot/state）。 */
  getAccounts: () => AccountRecord[];
  /** 自动批准总开关当前值（后端 settings.autoApprove）。 */
  getAutoApprove: () => boolean;
  /** 保存自动批准总开关：走 update_app_settings 全量保存，返回是否成功。 */
  setAutoApprove: (v: boolean) => Promise<boolean>;
  /** 触发一次额度同步（trigger_quota_sync），返回是否成功。 */
  refreshQuota: () => Promise<boolean>;
  /** 切到最佳可用号：已登录账号中剩余额度最高的那个（switch_account），无可用号返回 false。 */
  switchToBestAccount: () => Promise<boolean>;
  /** 导出加密备份：export_sync_bundle 全量导出 + 浏览器下载，返回文件名与字节数。 */
  exportBackup: (passphrase: string) => Promise<{ filename: string; bytes: number }>;
}

/** 玻璃参数（原型默认值：22px / 185% / 1 / 28px），只存本地 localStorage。 */
export interface GlassParams {
  /** 模糊 px，默认 22。 */
  blur: number;
  /** 饱和 %，默认 185。作用于 CSS 兜底面；引擎内部饱和度为引擎定值，不改。 */
  sat: number;
  /** 高光 0–2，默认 1。作用于 CSS 兜底面。 */
  hi: number;
  /** 圆角 px，默认 28。 */
  radius: number;
  /** 动效速度：default / quick（setGlassTempo）。 */
  tempo: "default" | "quick";
  /** 手动减动效：只关本岛 CSS 动效；引擎弹簧跟随系统减动效设置。 */
  reducedMotion: boolean;
}

export const DEFAULT_GLASS_PARAMS: GlassParams = {
  blur: 22,
  sat: 185,
  hi: 1,
  radius: 28,
  tempo: "default",
  reducedMotion: false,
};

const PARAMS_KEY = "yiwei_glass_params_v1";

export function loadGlassParams(): GlassParams {
  try {
    const raw = localStorage.getItem(PARAMS_KEY);
    if (!raw) return { ...DEFAULT_GLASS_PARAMS };
    const p = JSON.parse(raw) as Partial<GlassParams>;
    return {
      ...DEFAULT_GLASS_PARAMS,
      ...p,
      blur: clampNum(p.blur, 0, 40, DEFAULT_GLASS_PARAMS.blur),
      sat: clampNum(p.sat, 100, 250, DEFAULT_GLASS_PARAMS.sat),
      hi: clampNum(p.hi, 0, 2, DEFAULT_GLASS_PARAMS.hi),
      radius: clampNum(p.radius, 8, 40, DEFAULT_GLASS_PARAMS.radius),
      tempo: p.tempo === "quick" ? "quick" : "default",
      reducedMotion: Boolean(p.reducedMotion),
    };
  } catch {
    return { ...DEFAULT_GLASS_PARAMS };
  }
}

export function saveGlassParams(p: GlassParams): void {
  try {
    localStorage.setItem(PARAMS_KEY, JSON.stringify(p));
  } catch {
    /* 忽略：本地存不住不影响使用 */
  }
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || Number.isNaN(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

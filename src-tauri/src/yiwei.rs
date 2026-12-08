// 一维AI 新增后端模块（仅 Android）
// 纯函数 + Tauri 命令，不依赖 SessionManager 内部结构：
// 前端把 accounts 快照传进来，后端做聚合 / 健康判定 / 审批判定 / 备份加解密。
// 这样即使 session_manager.rs 仍有 cfg-gated 桌面分支，本模块也能独立编译、独立测试。
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::Manager; // yiwei_export_diagnostics 用 app.path().app_cache_dir()

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaOverview {
    pub total_accounts: usize,
    pub authed_accounts: usize,
    pub logged_out_accounts: usize,
    pub critical_accounts: usize,
    pub low_accounts: usize,
    pub healthy_accounts: usize,
    pub avg_remaining_percent: Option<f64>,
    pub lowest_remaining: Option<LowestAccount>,
    pub by_provider: Vec<ProviderQuota>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LowestAccount {
    pub provider_id: String,
    pub alias: String,
    pub remaining_percent: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderQuota {
    pub provider_id: String,
    pub total: usize,
    pub authed: usize,
    pub avg_remaining_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountHealth {
    pub provider_id: String,
    pub uuid: String,
    pub alias: String,
    pub status: String, // ok | warn | critical | offline
    pub reason: String,
    pub remaining_percent: Option<u8>,
    pub cookie_expires_in_days: Option<i64>,
    pub needs_action: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoApproveDecision {
    pub allowed: bool,
    pub requires_confirm: bool,
    pub reason: String,
}

/// 任何时候都必须人工确认的操作（删号 / 登出 / 付款 / 清数据 / 解绑）。
const ALWAYS_CONFIRM: &[&str] = &[
    "remove_account",
    "delete_group_chat",
    "clear_account_data",
    "logout",
    "payment",
    "purchase",
    "delete_profile",
    "unbind",
];

/// 自动批准开启时可放行的常规操作。
const AUTO_OK: &[&str] = &[
    "switch_account",
    "reload_account",
    "trigger_quota_sync",
    "select_provider",
    "copy_account_cookie",
    "send_group_message",
    "sync_group_message_reply",
];

fn account_remaining(v: &serde_json::Value) -> Option<u8> {
    if let Some(d) = v.get("quotaDetail") {
        if let Some(p) = d.get("planUsedPercent").and_then(|x| x.as_u64()) {
            return Some(100u8.saturating_sub(p as u8));
        }
    }
    v.get("quotaPercent").and_then(|x| x.as_u64()).map(|n| n as u8)
}

fn is_authed(v: &serde_json::Value) -> bool {
    v.get("authState").and_then(|x| x.as_str()) == Some("authenticated")
}

#[tauri::command]
pub fn yiwei_quota_overview(accounts: serde_json::Value) -> Result<QuotaOverview, String> {
    let list = accounts
        .as_array()
        .ok_or_else(|| "accounts 必须是数组".to_string())?;
    let mut authed = 0usize;
    let mut logged_out = 0usize;
    let mut critical = 0usize;
    let mut low = 0usize;
    let mut healthy = 0usize;
    let mut sum: u64 = 0;
    let mut n_rem = 0usize;
    let mut lowest: Option<LowestAccount> = None;
    let mut by_provider: Vec<ProviderQuota> = Vec::new();

    for acc in list {
        let pid = acc
            .get("providerId")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let alias = acc
            .get("alias")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let auth = is_authed(acc);
        if auth {
            authed += 1;
        } else {
            logged_out += 1;
        }
        let rem = account_remaining(acc);
        if let Some(r) = rem {
            sum += r as u64;
            n_rem += 1;
            if lowest.as_ref().map(|l| r < l.remaining_percent).unwrap_or(true) {
                lowest = Some(LowestAccount { provider_id: pid.clone(), alias: alias.clone(), remaining_percent: r });
            }
        }
        let status = match (auth, rem) {
            (false, _) => "offline",
            (true, Some(r)) if r == 0 => "critical",
            (true, Some(r)) if r <= 15 => "low",
            _ => "ok",
        };
        match status {
            "critical" => critical += 1,
            "low" => low += 1,
            "ok" => healthy += 1,
            _ => {}
        }
        let entry = by_provider
            .iter_mut()
            .find(|p: &&mut ProviderQuota| p.provider_id == pid);
        match entry {
            Some(p) => {
                p.total += 1;
                if auth { p.authed += 1; }
            }
            None => by_provider.push(ProviderQuota {
                provider_id: pid,
                total: 1,
                authed: if auth { 1 } else { 0 },
                avg_remaining_percent: None,
            }),
        }
    }
    // 各服务平均剩余（二次遍历，避免借用冲突）
    for p in by_provider.iter_mut() {
        let mut s: u64 = 0;
        let mut n = 0usize;
        for acc in list {
            let pid = acc.get("providerId").and_then(|x| x.as_str()).unwrap_or("");
            if pid == p.provider_id {
                if let Some(r) = account_remaining(acc) {
                    s += r as u64;
                    n += 1;
                }
            }
        }
        p.avg_remaining_percent = if n > 0 { Some(s as f64 / n as f64) } else { None };
    }
    Ok(QuotaOverview {
        total_accounts: list.len(),
        authed_accounts: authed,
        logged_out_accounts: logged_out,
        critical_accounts: critical,
        low_accounts: low,
        healthy_accounts: healthy,
        avg_remaining_percent: if n_rem > 0 { Some(sum as f64 / n_rem as f64) } else { None },
        lowest_remaining: lowest,
        by_provider,
    })
}

#[tauri::command]
pub fn yiwei_health_check(accounts: serde_json::Value) -> Result<Vec<AccountHealth>, String> {
    let list = accounts
        .as_array()
        .ok_or_else(|| "accounts 必须是数组".to_string())?;
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let mut out = Vec::new();
    for acc in list {
        let pid = acc.get("providerId").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let uuid = acc.get("uuid").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let alias = acc.get("alias").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let rem = account_remaining(acc);
        let cookie_days = acc
            .get("cookieExpiresAtMs")
            .and_then(|x| x.as_i64())
            .map(|exp| (exp - now_ms) / 86_400_000);
        let (status, reason, needs_action) = if !is_authed(acc) {
            ("offline", "未登录或已登出，需重新登录".to_string(), true)
        } else if cookie_days.is_some_and(|d| d <= 0) {
            ("critical", "Cookie 已过期，需重新登录或刷新".to_string(), true)
        } else if rem == Some(0) {
            ("critical", "额度已用尽".to_string(), true)
        } else if cookie_days.is_some_and(|d| d <= 1) {
            ("warn", "Cookie 将在 1 天内过期".to_string(), true)
        } else if rem.is_some_and(|r| r <= 15) {
            ("warn", "剩余额度偏低（≤15%）".to_string(), false)
        } else if cookie_days.is_some_and(|d| d <= 7) {
            ("warn", "Cookie 将在 7 天内过期".to_string(), false)
        } else {
            ("ok", "正常".to_string(), false)
        };
        out.push(AccountHealth {
            provider_id: pid,
            uuid,
            alias,
            status: status.to_string(),
            reason,
            remaining_percent: rem,
            cookie_expires_in_days: cookie_days,
            needs_action,
        });
    }
    // 需要处理的排前面
    out.sort_by_key(|h| (!h.needs_action, h.status.clone()));
    Ok(out)
}

#[tauri::command]
pub fn yiwei_auto_approve_check(action: String, auto_approve: bool) -> AutoApproveDecision {
    let a = action.trim();
    if ALWAYS_CONFIRM.contains(&a) {
        return AutoApproveDecision {
            allowed: false,
            requires_confirm: true,
            reason: format!("「{a}」属于高危操作，一律需要人工确认，自动批准不放行"),
        };
    }
    if !auto_approve {
        return AutoApproveDecision {
            allowed: false,
            requires_confirm: true,
            reason: "自动批准未开启，请人工确认".to_string(),
        };
    }
    if AUTO_OK.contains(&a) {
        return AutoApproveDecision {
            allowed: true,
            requires_confirm: false,
            reason: format!("「{a}」是常规操作，已自动放行"),
        };
    }
    AutoApproveDecision {
        allowed: false,
        requires_confirm: true,
        reason: format!("「{a}」不在自动放行白名单内，请人工确认"),
    }
}

fn derive_key(passphrase: &str, salt: &[u8]) -> [u8; 32] {
    use pbkdf2::pbkdf2_hmac;
    let mut key = [0u8; 32];
    pbkdf2_hmac::<sha2::Sha256>(passphrase.as_bytes(), salt, 100_000, &mut key);
    key
}

#[tauri::command]
pub fn yiwei_backup_encrypt(bundle_json: String, passphrase: String) -> Result<String, String> {
    use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
    if passphrase.trim().len() < 6 {
        return Err("备份口令至少 6 位".to_string());
    }
    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    use rand::RngCore;
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let key = derive_key(&passphrase, &salt);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let ct = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), bundle_json.as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "format": "yiwei-ai-backup-v1",
        "kdf": "pbkdf2-hmac-sha256-100k",
        "cipher": "aes-256-gcm",
        "salt": B64.encode(salt),
        "nonce": B64.encode(nonce_bytes),
        "ciphertext": B64.encode(ct),
    })
    .to_string())
}

#[tauri::command]
pub fn yiwei_backup_decrypt(encrypted_json: String, passphrase: String) -> Result<String, String> {
    use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
    let v: serde_json::Value =
        serde_json::from_str(&encrypted_json).map_err(|_| "备份文件格式不正确".to_string())?;
    if v.get("format").and_then(|x| x.as_str()) != Some("yiwei-ai-backup-v1") {
        return Err("不是一维AI备份文件".to_string());
    }
    let salt = B64
        .decode(v.get("salt").and_then(|x| x.as_str()).unwrap_or(""))
        .map_err(|_| "备份 salt 无效".to_string())?;
    let nonce_bytes = B64
        .decode(v.get("nonce").and_then(|x| x.as_str()).unwrap_or(""))
        .map_err(|_| "备份 nonce 无效".to_string())?;
    let ct = B64
        .decode(v.get("ciphertext").and_then(|x| x.as_str()).unwrap_or(""))
        .map_err(|_| "备份密文无效".to_string())?;
    let key = derive_key(&passphrase, &salt);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let pt = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ct.as_slice())
        .map_err(|_| "口令错误或备份已损坏".to_string())?;
    String::from_utf8(pt).map_err(|_| "备份解密后不是有效文本".to_string())
}

// ---- 导出诊断日志（2026-11-28 闪退修复）----
// 以前闪退后拿不到日志：Rust panic 只在 logcat 里，用户没有 adb 就没法提供。
// 现在设置页一个按钮就能导出：本应用的 logcat 片段 + 之前记下的启动失败 /
// Java 崩溃日志，写进 cacheDir 的文件，并把全文回给前端（可复制发给开发者）。
// 注意：Android 上应用无需 READ_LOGS 权限就能读到自己的 logcat 行；
// 其它应用的日志读不到，只会拿到本应用相关的行，正好够用。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsExport {
    pub file_name: String,
    pub path: String,
    pub lines: usize,
    pub bytes: usize,
    pub content: String,
}

const DIAG_KEYWORDS: &[&str] = &[
    "yiwei", "tauri", "androidruntime", "webview", "chromium", "emojicompat", "zxing",
    "fatal", "uncaught", "noclassdef", "dlopen", "sigabrt", "panicked",
];

fn diag_line_matches(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    DIAG_KEYWORDS.iter().any(|k| lower.contains(k))
}

#[tauri::command]
pub fn yiwei_export_diagnostics(app: tauri::AppHandle) -> Result<DiagnosticsExport, String> {
    use std::time::{SystemTime, UNIX_EPOCH};
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法定位缓存目录：{e}"))?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut out: Vec<String> = Vec::new();
    out.push("一维AI 诊断日志".to_string());
    out.push(format!("package: me.yiwei.ai"));
    out.push(format!("version: {}", env!("CARGO_PKG_VERSION")));
    out.push(format!("arch: {}", std::env::consts::ARCH));
    out.push(format!("unix_ts: {ts}"));
    out.push(String::new());

    // 1) 之前记下的启动失败日志（setup 降级 / 外层 catch_unwind 写的）。
    let startup_log = cache_dir.join("yiwei-startup-error.log");
    out.push("== yiwei-startup-error.log ==".to_string());
    match std::fs::read_to_string(&startup_log) {
        Ok(s) if !s.trim().is_empty() => out.push(s),
        _ => out.push("(无记录：本次启动未经过启动失败降级)".to_string()),
    }
    out.push(String::new());

    // 2) Rust panic 日志（#83：install_panic_hook 写进 yiwei-rust-panic.log）。
    let panic_log = cache_dir.join("yiwei-rust-panic.log");
    out.push("== yiwei-rust-panic.log ==".to_string());
    match std::fs::read_to_string(&panic_log) {
        Ok(s) if !s.trim().is_empty() => out.push(s),
        _ => out.push("(无记录)".to_string()),
    }
    out.push(String::new());

    // 3) Java 层未捕获异常日志（MainActivity 写的 yiwei-crash.log）。
    let crash_log = cache_dir.join("yiwei-crash.log");
    out.push("== yiwei-crash.log ==".to_string());
    match std::fs::read_to_string(&crash_log) {
        Ok(s) if !s.trim().is_empty() => out.push(s),
        _ => out.push("(无记录)".to_string()),
    }
    out.push(String::new());

    // 4) 本应用 logcat 片段（只取含关键词的行，避免把无关日志全倒出来）。
    out.push("== logcat -d -t 2000（仅含关键词的行） ==".to_string());
    let logcat_lines: Vec<String> = (|| {
        let output = std::process::Command::new("logcat")
            .args(["-d", "-t", "2000"])
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        let kept: Vec<String> = text
            .lines()
            .filter(|l| diag_line_matches(l))
            .map(|l| l.to_string())
            .collect();
        Some(kept)
    })()
    .unwrap_or_default();
    if logcat_lines.is_empty() {
        out.push("(未取到相关 logcat 行：可能已被系统轮转掉，或本次启动后无相关日志)".to_string());
    } else {
        out.extend(logcat_lines.iter().cloned());
    }

    let content = out.join("\n");
    // 内容截断到 200KB，避免前端一次传回超大文本。
    let content: String = content.chars().take(200_000).collect();
    let lines = content.lines().count();
    let file_name = format!("yiwei-diagnostics-{ts}.log");
    let path = cache_dir.join(&file_name);
    std::fs::write(&path, &content).map_err(|e| format!("写诊断日志失败：{e}"))?;
    Ok(DiagnosticsExport {
        file_name,
        path: path.to_string_lossy().into_owned(),
        lines,
        bytes: content.len(),
        content,
    })
}

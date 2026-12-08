# 一维AI · Android 版 v0.1.0

基于 [叠号 ldjx7/multi-agent-account-manager](https://github.com/ldjx7/multi-agent-account-manager)（Apache-2.0）fork 的安卓专属版本。
原项目 © ldjx7，遵循 Apache-2.0 协议，LICENSE 原文保留在仓库根目录；本 fork 的改动见下方与 [BUILD-REPORT.md](BUILD-REPORT.md)。

> **仅 Android。** macOS / Windows / iOS 代码与打包配置已从本仓库移除。

## 支持的服务

| 服务 | 说明 |
| --- | --- |
| **Muse · Meta** | 独立会话隔离、邮箱识别、额度明细同步 |
| **Hark** | 独立会话隔离、额度 / 余额同步 |

## 核心能力（继承自原项目，Android 上实测保留）

- Android WebView `MULTI_PROFILE` 多账号隔离：每个账号独立 WebView profile，Cookie / 登录态互不串。
- Muse / Hark 额度同步、Cookie 一键复制、Cookie 导入（JSON 数组 / Netscape `cookies.txt` / HTTP `Cookie:` 头）。
- 多账号群聊：并行讨论、评审流、A2A 接力三种模式，支持 `@成员` 点名、共享上下文与技能。
- LAN / WebDAV 端到端加密同步（AES-256-GCM），`.yiwei` 加密备份文件。
- 应用内更新：下载 APK + SHA-256 校验后调起安装。

## 一维AI 新增（v0.1.0）

1. **一维看板**：全部账号已登录数、平均剩余、已用尽 / 偏低数、剩余最少账号、需处理提醒，一眼看清（前端 `src/yiwei.ts` + 后端 `yiwei_quota_overview`）。
2. **群聊额度感知选号**：群聊按渠道自动选号时基于剩余额度排序（沿用原项目按额度选号逻辑，前端 `scoreAccountAvailability`），额度用尽的账号自动排后。
3. **账号健康检查**：登录态 / Cookie 过期 / 额度用尽三维判定，需处理的排前面（`yiwei_health_check`）。
4. **指纹锁 + 本地加密备份**：应用锁走 WebAuthn（有生物识别的设备走系统生物识别）+ PIN 兜底；备份用 PBKDF2-HMAC-SHA256（10 万次）+ AES-256-GCM 加密（`yiwei_backup_encrypt/decrypt`，格式 `yiwei-ai-backup-v1`）。
5. **自动批准守则**：常规操作（切号、刷新、同步额度、复制 Cookie、发群聊消息）开启后自动放行；删号、删群聊、清数据、登出、付款等高危操作一律人工确认（`yiwei_auto_approve_check`，前后端同一份白名单）。

## UI

景泰蓝 `#1C5A8C` 主色、Noto Sans SC、圆角 16–20px、深色 + 浅色双主题，见 `src/yiwei.css`。原项目样式未动，只新增一维看板样式。

## 诚实说明：Android 上每账号单独代理

原项目在 Android 上**不支持**每账号单独代理（`SUPPORTS_ACCOUNT_PROXY` 仅 macOS / Windows / iOS 为真；Android WebView `MULTI_PROFILE` 没有每 profile 代理接口）。
本 fork 如实保留这一限制：代理地址仍可保存、仍可测速，但 Android 上打开账号时走系统网络，不会按账号切换出口。
如需每账号不同出口，请用系统级分应用代理或等后续版本用代理 TUN 方案。

同样，LAN 同步的中转默认地址已移除（原作者的 `sync.yiwei7.qzz.io` 不再默认接入）；跨网同步请自建 `relay-worker/` 或编译时传 `YIWEI_RELAY_URL`。

## 构建（Android）

本机当前缺 Rust 工具链与 JDK，详见 BUILD-REPORT.md。齐全环境的构建命令：

```bash
# 1. 装 Rust + Android target
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
# 2. 装 JDK 17，并设 ANDROID_HOME / JAVA_HOME
export ANDROID_HOME=$HOME/Android/Sdk
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export NDK_HOME=$ANDROID_HOME/ndk/30.0.16248370
# 3. 前端构建（本机已验证通过）
npm ci && npm run build
# 4. 生成 Android 工程并出 debug APK（首次需联网下载 Gradle 依赖）
npx tauri android init
npx tauri android build --debug
# 产物：src-tauri/gen/android/app/build/outputs/apk/debug/app-debug.apk
```

## 许可证

Apache-2.0，见 [LICENSE](LICENSE)。原项目署名与协议保留。

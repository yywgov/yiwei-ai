# 一维AI v0.1.0 — BUILD-REPORT

- 日期：2026-11-28
- 源码（上游）：叠号 `ldjx7/multi-agent-account-manager`，Apache-2.0，fork 时上游版本 v0.2.4
- 新工程：`~/workspace/goals/ai/yiwei-ai-app/`
- 应用名：**一维AI**，包名：**`me.yiwei.ai`**，版本：**0.1.0**
- 目标：仅 Android

## 为什么选 me.yiwei.ai

二选一里选了 `me.yiwei.ai` 而不是 `com.yiwei.ai`，原因：
用户已有同命名空间的自有应用——一维耳机包名 `me.yiwei.pods`。`me.yiwei.*` 是用户已在用的个人品牌命名空间，前后一致；`com.yiwei.ai` 则无此对应。

## 改了哪些文件

### 重命名（批量，全仓库 27 个文件）
- 应用名：叠号 → 一维AI；`productName`、窗口标题、托盘文案、`APP_TITLE` 均已改。
- 包名：`com.ldjx.accountmanager` → `me.yiwei.ai`（含 Kotlin 插件包路径 `com/ldjx/accountmanager` → `me/yiwei/ai`、插件 namespace `me.yiwei.ai.session`）。
- 工程名：`multi-agent-account-manager` → `yiwei-ai`；Rust lib 名 → `yiwei_ai_lib`。
- 同步文件名：`maam-sync.maam` → `yiwei-sync.yiwei`；备份魔数 `YIWEI_SYNC`。
- 更新源：指向占位仓库 `github.com/yiwei/yiwei-ai`（见“未完成”——该仓库尚未创建，应用内更新在创建 Release 前会报 404，由原有逻辑兜底提示）。

### Android-only 精简（已删除）
- `src-tauri/Cargo.toml`：重写，删除全部桌面 / macOS / Windows 依赖段（`tauri-plugin-global-shortcut`、`open`、`reqwest` 桌面版、`arboard`、`objc2*`、`windows`、`wry`、`webview2-com`、`tauri-runtime`）。
- `src-tauri/tauri.conf.json`：`targets` 改为 `["apk"]`，删除 macOS / Windows / iOS 打包段，图标只留 Android 通用的 32/128。
- 删除：`src-tauri/icons/ios/`、`icon.icns`、`icon.ico`、`src-tauri/nsis/`、`scripts/build-ios-ipa.sh`、`src-tauri/plugins/account-session/ios/`、旧的 `.github/workflows/`（桌面 dmg/nsis 发布流）。
- 新增：`.github/workflows/android.yml`（GitHub Actions 上出 debug APK）。

### Android-only 精简（未彻底删、如实说明）
- `src-tauri/src/lib.rs` / `platform.rs` / `session_manager.rs` / `updater.rs` 里仍有 231 处 `cfg(desktop)` / `cfg(target_os = "macos")` / `cfg(windows)` 分支。
  这些分支在 Android 目标下编译期即被排除，不进 APK、不执行，但源码里还在。
  没敢逐行删：`session_manager.rs` 单文件 15,234 行，桌面分支与移动分支共用大量函数，盲删会断编译；且本机无 cargo，删完无法验证。
  下一步（有 cargo 后）：按 `cargo build --target aarch64-linux-android` 的报错逐个抽离桌面分支，或等设计同事定稿后再做一次源码清理。

### 一维AI 新增功能（代码已落地，不只是文档）

| # | 功能 | 后端（Rust） | 前端（TS） | 状态 |
|---|---|---|---|---|
| 1 | 额度总览看板 | `src-tauri/src/yiwei.rs` `yiwei_quota_overview` | `src/yiwei.ts` `computeQuotaOverview` / `renderYiweiDashboard`，已接入移动端 `render()` | 前端构建验证通过，样式在 `src/yiwei.css` |
| 2 | 群聊额度感知选号 | 沿用原项目逻辑（按渠道自动选号时按剩余额度排序，`scoreAccountAvailability`；额度用尽账号排后） | — | 继承，未改算法，只在 README/看板中显性化 |
| 3 | 账号健康检查 | `yiwei_health_check`（登录态 / Cookie 过期 / 额度用尽，需处理的排前面） | `checkAccountHealth`，看板中显示“需处理”提醒 | 前端验证通过；Rust 未编译验证（无 cargo） |
| 4 | 指纹锁 + 本地加密备份 | `yiwei_backup_encrypt/decrypt`：PBKDF2-HMAC-SHA256（10 万次）+ AES-256-GCM，格式 `yiwei-ai-backup-v1` | `tryWebAuthnUnlock`（走系统生物识别）+ PIN 兜底，`setAppLockEnabled` | 前端验证通过；Rust 未编译验证。诚实说明：Android WebView 没有原生指纹 API 直通，未冒充系统级指纹锁 |
| 5 | 自动批准守则 | `yiwei_auto_approve_check` | `autoApproveCheck`（同一份白名单） | 前后端白名单一致；高危操作（删号/删群聊/清数据/登出/付款）一律人工确认 |

另：中转默认地址已移除。原作者的 `sync.yiwei7.qzz.io` 不再默认接入（`OFFICIAL_RELAY_URL` 默认空串）；跨网同步请自建 `relay-worker/` 或编译时传 `YIWEI_RELAY_URL`。

### UI（DESIGN.md 不存在时用的落地版）
- `~/workspace/goals/ai/` 下没有 DESIGN.md / 原型文件，故按任务指令先用一版可用设计：
  主色景泰蓝 `#1C5A8C`、深色 + 浅色双主题、圆角 16–20px、Noto Sans SC（`src/yiwei.css`）。
- 原项目 `styles.css` 未动，只新增看板样式，避免回归。

## 构建结果

### ✅ 前端构建：成功（已验证）
```
cd ~/workspace/goals/ai/yiwei-ai-app
npm ci && npm run build   # tsc + vite，退出码 0
dist/index.html 0.52 kB
dist/assets/index-VoaiAP7P.css 66.75 kB
dist/assets/index-MmKfVWnN.js 163.02 kB
```
产物里已确认含 `yiwei-dashboard` 样式与看板逻辑（`dist/assets/*.css` 命中 1 处，`*.js` 命中 9 处）。

### ❌ Android APK：未构建成功（环境缺失，不是代码报错）
本机环境核查（2026-11-28）：
- Node v24.22.1、npm 10.9.4：✅ 有
- Android SDK：✅ 有（`~/Android/Sdk`，platforms `android-36`，build-tools `36.0.0` / `37.0.0`，NDK `30.0.16248370`，cmdline-tools latest）
- Rust / cargo / rustc：❌ 无（`~/.cargo/bin` 不存在，PATH 里无 cargo）
- JDK / java：❌ 无（`java` 命令不存在，`/usr/lib/jvm` 不存在）
- `src-tauri/gen/android/`：❌ 不存在（原仓库未提交该目录，需 `npx tauri android init` 生成，而该命令需 cargo）

因此没有 APK、没有 SHA256——**没有伪造**。齐全环境后的命令（也写在 README 里）：
```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
# 装 JDK 17，并设 ANDROID_HOME / JAVA_HOME / NDK_HOME
export ANDROID_HOME=$HOME/Android/Sdk
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export NDK_HOME=$ANDROID_HOME/ndk/30.0.16248370
cd ~/workspace/goals/ai/yiwei-ai-app
npm ci && npm run build
npx tauri android init
npx tauri android build --debug
# 产物：src-tauri/gen/android/app/build/outputs/apk/debug/app-debug.apk
```
另外 Rust 代码（`yiwei.rs` 与改动的 `lib.rs` / `sync_bundle.rs`）**未经 cargo 编译验证**，首次 `cargo check` 可能会报少量类型 / 借用问题，需在有工具链的机器上修一轮。`yiwei.rs` 特意写成不依赖 `SessionManager` 内部结构的纯函数 + 命令，就是为了让这一轮好修。

## 部署到 GitHub：❌ 未推（token 失效，等用户给新 token）

- 账号：`yiweishurufa`，目标仓库：`yiweishurufa/yiwei-ai`（public，Apache-2.0）。
- 检查：`python3 ~/workspace/custom-connectors/custom.github/bin/gh.py user`
  结果：`urllib.error.HTTPError: HTTP Error 401: Unauthorized`（退出码 1）。
  与记忆一致：旧 token `muse-maintain-all` 已于 2026-11-15 到期，用户说过要续新 token，但**至今未提交验证**。
- 按要求：没有自己编 token，没有删旧 token，没有假装已部署。
- `gh.py` 现有命令只有 `user / repo / repos / readme / contents`，没有创建仓库 / 推送功能，创建仓库需用 GitHub API 或 `gh` CLI。

### 用户给新 token 后，推送命令清单（照抄即可）

```bash
# 0. 先在 https://github.com/new 建空仓库 yiweishurufa/yiwei-ai
#    选 Public，不勾 README / .gitignore / license（本地已有 LICENSE 和 README）
#    ——或用 API 建（需新 token）：
#    curl -X POST https://api.github.com/user/repos \
#      -H "Authorization: Bearer <新TOKEN>" \
#      -H "Accept: application/vnd.github+json" \
#      -d '{"name":"yiwei-ai","description":"一维AI · Muse / Hark 多账号隔离切换（仅 Android），fork 自 ldjx7/multi-agent-account-manager","private":false,"license_template":"apache-2.0"}'

# 1. 进本地工程、初始化 git（node_modules / dist / target / gen/android 已在 .gitignore 里，不会误推）
cd ~/workspace/goals/ai/yiwei-ai-app
git init -b main
git add -A
git status --short | head -30   # 先核对一遍，没有 node_modules / dist / *.keystore 再提交
git commit -m "一维AI v0.1.0：Android-only fork of ldjx7/multi-agent-account-manager

- 应用名一维AI，包名 me.yiwei.ai；删 macOS/Windows/iOS 打包与依赖
- 新增额度总览看板、健康检查、自动批准守则、PBKDF2+AES-GCM 加密备份
- 移除原作者默认中转地址；Android 每账号单独代理限制见 README"

# 2. 关联远端并推送（<新TOKEN> 由用户提供，不要写进文件、不要进 git 历史）
git remote add origin https://github.com/yiweishurufa/yiwei-ai.git
git push -u origin main
# 更安全的做法：用 gh CLI（会走交互式登录，不把 token 留在命令历史里）
# gh auth login
# gh repo create yiweishurufa/yiwei-ai --public --source=. --remote=origin --push

# 3. 核对
#    打开 https://github.com/yiweishurufa/yiwei-ai ，确认 README、LICENSE、BUILD-REPORT.md 都在
#    再跑一次 Actions：.github/workflows/android.yml 会在 main 推送时自动出 debug APK
```

## 下一步（按顺序）
1. 用户提供 GitHub 新 token（`muse-maintain-all-v2`，按 2026-10-28 的约定：新 token 提交并验证通过后再删旧 token）→ 按上节清单推送到 `yiweishurufa/yiwei-ai`。
2. 在有 Rust + JDK 17 的机器（或 GitHub Actions）上跑 `cargo check --target aarch64-linux-android`，修 `yiwei.rs` / `lib.rs` 可能的类型问题，再 `tauri android build --debug` 出首个 APK，算 SHA256。
3. 设计同事的 DESIGN.md / 原型落地后，把 `src/yiwei.css` 与看板样式按设计稿替换。
4. 再做一轮源码清理：删 `lib.rs` / `platform.rs` / `session_manager.rs` 里残留的 231 处桌面 cfg 分支（需 cargo 验证，不盲删）。
5. 创建 GitHub Release 后，应用内更新（`updater.rs`，源 `github.com/yiwei/yiwei-ai`）才能正常工作；此前会报 404 兜底提示。

---

## 2026-11-28 APK 构建复核

### 结论：✅ 成功，已建成 debug APK

- **APK 路径**：`~/workspace/goals/ai/yiwei-ai-app/manual-build/out/yiwei-ai-debug.apk`
- **大小**：22,347,771 字节（约 21.3 MB）
- **SHA256**：`5eb5b5e99592b568384d2ab5676dae7b878fed2dddd6b939ce36729647d3990a`
- **包名**：`me.yiwei.ai`，versionCode `1000`，versionName `0.1.0`
- **签名**：debug keystore（`manual-build/debug.keystore`，androiddebugkey），`apksigner verify` 输出 `Verifies`
- **架构**：仅 arm64-v8a（Rust `.so` 只有 arm64；用户手机 OPPO Find X7 Ultra 是 arm64，可装）
- **SDK**：compileSdk 36 / targetSdk 36 / minSdk 24（SDK 里只有 android-36 平台，gen 里写的 37 已统一降到 36）
- **未真机安装验证**：本机无安卓设备/模拟器，验证止于 `file` + `aapt2 dump badging` + `apksigner verify` + dex 内容抽查；首次真机启动仍需用户实测。

### 验证输出（`aapt2 dump badging`）

```
package: name='me.yiwei.ai' versionCode='1000' versionName='0.1.0' platformBuildVersionName='16' platformBuildVersionCode='36' compileSdkVersion='36' compileSdkVersionCodename='16'
targetSdkVersion:'36'
application: label='一维AI' icon='res/mipmap-anydpi-v26/ic_launcher.xml'
launchable-activity: name='me.yiwei.ai.MainActivity' label='一维AI' icon=''
native-code: 'arm64-v8a'
```

dex 抽查：`MainActivity`、`TauriActivity`、`AccountWebActivity`、`QrScannerActivity` 均在 dex 内（方法数超 64K，分成 classes.dex + classes2.dex）；`System.loadLibrary("yiwei_ai_lib")`（生成代码 `generated/Rust.kt:18`）字符串在 classes2.dex 内；assets 含 `index.html`、`assets/index-*.js/css`、`logos/*`、`tauri.conf.json`。

### 为什么没走 Gradle（主因，2026-11-28 白天已定位）

沙箱拦截 Java 进程的出站/环回 TCP：Gradle daemon（Java 客户端 ↔ Java daemon 的环回 TCP）无法工作，客户端 dispatch 后 3ms 即 `Broken pipe`，daemon 日志无任何连接记录；wrapper 下载也因代理 CONNECT 响应解析失败而卡住。与代码无关。本次改走手动打包，全程本地工具，不依赖 Gradle daemon。

### 手动打包流水线（脚本可复现）

脚本：`manual-build/build_apk.py`（一键跑完）；依赖解析器：`manual-build/resolve_deps.py`（Google Maven + Maven Central，curl 版）；Kotlin 编译器：`manual-build/kotlinc/`（2.2.10）。

流程：`aapt2 compile`（app res + 插件 res + 27 个 AAR res）→ `aapt2 link`（出 linked.apk + R.java）→ 手写 `BuildConfig.java`（app 与 app.tauri 各一份，DEBUG=true）→ `kotlinc -jvm-target 1.8` 编 39 个 .kt + 生成的 R.java/BuildConfig → `d8 --min-api 24` 出 dex → Python 打包（dex + assets(dist/* + tauri.conf.json) + `lib/arm64-v8a/libyiwei_ai_lib.so`，stored 不压缩）→ `zipalign -p 4` → `apksigner sign`（debug keystore）→ `aapt2 dump badging` + `sha256sum` 验证。

依赖：77 个唯一坐标、86 个 artifact（含 transitive）；AAR 的 classes.jar 解到 `manual-build/libs/`（52+ 个 jar）。

### 构建中修掉的问题（均在脚本/解析器里固化，非一次性手工操作）

1. `src-tauri/tauri.conf.json` 的 `"targets":["apk"]` 非法，已改为 `"targets":[]`；`npx tauri android init` 已成功，`gen/android/` 已生成。
2. `cargo check --target aarch64-linux-android` 通过（约 3 分 13 秒），仅 4 条 dead_code 警告，`yiwei.rs` / `lib.rs` 无类型错误，无需修。
3. 合并 Manifest 缺 `package` 属性（AGP 时代 Manifest 本来不写 package，靠 build.gradle 的 namespace）：合并时补 `package="me.yiwei.ai"`。
4. recyclerview 1.0.0 与 1.1.0 资源冲突：同一 artifact 只留最高版（Gradle 同款规则），已固化到脚本 `_dedupe_deps`。
5. material 1.12.0 与 appcompat 1.7.1 的 `styleable/SearchView` 定义不同：库资源必须走 aapt2 link 的 `-R` 输入（按并集合并 styleable），位置参数只放 app 资源——这是 AGP 的实际做法，已用最小实验验证。
6. 依赖解析器漏依赖（两处 bug 已修）：`${project.version}` 未定义导致 jackson-databind 的依赖被跳过；版本范围 `[2.6.2]` 被直接丢弃；另把 `runtime` 作用域也纳入（arch core-runtime 等运行期需要）。jackson-core / jackson-annotations 2.15.3（databind 用 `${jackson.version.core}` 等深层父 POM 属性，解析器只读一层父 POM，仍解析不到）已手动补进 `manual-build/deps/`。
7. `lifecycle-runtime-ktx:2.6.1` 与 `lifecycle-runtime-android:2.10.0` 类重复（`FlowExtKt` 等）：2.10.0 的 ktx 是空转接包，Gradle 本来就会升到 2.10.0；已把 2.10.0 空包放进 deps，去重后生效。
8. d8 不接受含 `META-INF/*.kotlin_module` 的裸 classes 目录（`Unsupported source file type`）：先把 classes 打成 jar 再喂 d8。
9. d8 跨 jar 类重复：dex 前扫描全部输入 jar，重复类只保留第一份（app 类优先，其余从后出现的 jar 里剔掉）；本轮剔了 annotations-13.0.jar 里的 32 个重复类（与 org.jetbrains:annotations 23.0.0 撞）。
10. Rust debug `.so` 未 strip 时 147MB、APK 达 153MB：只 strip 副本（target 目录原文件不动），`.so` 剩 15.7MB，APK 剩 22.3MB；仍是 debug 构建（BuildConfig.DEBUG=true，无混淆/无 release 优化）。

### 仍待办（不影响本次 APK）

- ~~**仓库源码修复**：插件 Manifest 引用 `@xml/yiwei_network_security_config`，但插件 res 里文件实际叫 `maam_network_security_config.xml`~~——**已于 2026-11-28 图标返工一节中完成**（源文件正式改名，构建脚本的复制兜底已删除，改为断言校验）。
- 首次真机安装启动实测（用户手机 OPPO Find X7 Ultra，arm64）：确认能进主界面、额度看板与账号流程正常。
- GitHub Actions（`.github/workflows/android.yml`）仍可作为后续出包的正规通道，待父 agent 用新 token 推送后自动跑。
- 231 处桌面 cfg 分支清理、DESIGN.md 落地后样式替换，仍按上文“下一步”排期。

### 环境（本次复核时）

Node v24.22.1、npm 10.9.4；JDK 17.0.21.1（`JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64`）；Rust stable 1.100.1（rustup，targets 含 aarch64/armv7/x86_64/i686-linux-android）；Android SDK `~/Android/Sdk`（platforms android-36，build-tools 36.0.0/37.0.0，NDK 30.0.16248370，cmdline-tools latest）。

---

## 2026-11-28 图标返工 + 闪退排查

用户投诉两件事：① 图标还是叠号原图（亮蓝底 + 两张错叠卡片 + 白色人形），只改了名字和包名；② 刚发的 APK 在手机上闪退，压根打不开。两件事一起处理，本节是完整记录。

### 新 APK（图标返工版）

- 路径：`manual-build/out/yiwei-ai-debug.apk`
- 大小：22,364,069 字节（21.3 MB）
- SHA256：`d23e0e03eddb6b6b67c798955dc8d6f59dd63429f531e9ce8aa33a11bfecff4a`
- 包名 `me.yiwei.ai`，versionCode 1000，versionName 0.1.0，label 一维AI，入口 `me.yiwei.ai.MainActivity`（可启动），native-code arm64-v8a，targetSdk 36 / minSdk 24
- `apksigner verify` 通过（v2 + v3 scheme，1 个签名者，debug keystore）
- 构建：先 `npm run build`（前端，dist 0.52 kB index.html / 66.75 kB CSS / 163.02 kB JS），再 `manual-build/build_apk.py`（build12，exit 0）

### 新图标（方向②，默认主推）

- 设计：两张错叠卡片——后片月白 #D6ECF0、前片景泰蓝 #1C5A8C（鎏金 #C99A3C 描边，与同色背景区分）、前片中央一道鎏金“一”（取“一维”的“一”，表示切换）。无文字、无品牌名、无 emoji、无人形、无亮蓝底。1024×1024 不透明底（角落像素 #1C5A8C 不透明），占画布约 66%。
- 生成方式：SVG 手绘 + Pillow 4 倍超采样光栅化（不用 AI 生图、不直接拿原图标改色，保证品牌色精确、可复现）。脚本：`manual-build/make_icons.py`（可重复跑）。
- 评分（按 design-playful-app-icons 100 分量表自评）：方向② 89/100（含义 18、轮廓 18、小尺寸 17、色彩 14、一致 9、原创 8、平台 5）；32 px 下仍可辨（白角 + 金“一”）；灰度下靠明暗对比可辨。
- 3 个备选方向（`~/workspace/goals/ai/files/icon-options/`，PNG + SVG 各一份）：
  - ① `option-1-seal` 方章“一”+ 鎏金描边（深景泰蓝方章，金边 + 金“一”），自评 87/100
  - ② `option-2-cards` 错叠卡片（默认主推），自评 89/100
  - ③ `option-3-ring` 圆形额度环，缺口处长出金“一”，自评 80/100（环形较通用，略弱）
  - 另有 `comparison-old-vs-new.png`（新旧图标并排 + 32 px 对照）、`old-icon-512.png` / `old-app-logo.svg`（旧图备份，仅作对照）、`new-32-grayscale.png`
- 替换清单（全部换掉，逐文件像素核对：45 个 PNG 均不含 #1556E8 / #0047FF / #65DED0）：
  - `public/logos/app-logo.svg`（新 SVG；注意：APK 里的 assets 来自 `dist/`，第一次重建后发现 `dist/logos/app-logo.svg` 仍是 11-27 旧拷贝，已用 `npm run build` 刷新后重新打包，二次验证通过）
  - `src-tauri/icons/icon.png`（512）、`128x128.png`、`128x128@2x.png`（256）、`64x64.png`、`32x32.png`、`Square30/44/71/89/107/142/150/284/310x310Logo.png`、`StoreLogo.png`（50）
  - Android：`src-tauri/icons/android/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png`（48/72/96/144/192）、`ic_launcher_round.png`（同尺寸，圆形遮罩）、`ic_launcher_foreground.png`（108/162/216/324/432，透明底）、`android-foreground.svg`（108dp 视图）、`android/values/ic_launcher_background.xml`（→ #1C5A8C）
  - 同步替换 `src-tauri/gen/android/app/src/main/res/` 下对应的全部 mipmap 图和 `values/ic_launcher_background.xml`（APK 图标实际从 gen 树取，两边必须一致；md5 校验两边一致）
  - `src-tauri/icons/icon.json` 的 `bg_color` → `#1C5A8C`
  - `icon.ico` / `icon.icns` 不存在（Android 精简时已删），无需替换
  - 未动：`public/logos/muse.png`、`public/logos/hark.svg`（服务 logo，不是应用图标）
  - 遗留小项：`src-tauri/gen/.../res/drawable/ic_launcher_background.xml` 仍是 Tauri 模板残留的绿色（#3DDC84）网格矢量，无任何引用（自适应图标用的是 `@color/ic_launcher_background`），未删除，仅记录。

### 闪退排查（本机无真机/模拟器，未能复现；以下为静态复核 + 已修项 + 排序后的可能原因）

**静态复核结果（旧 APK 重新拆包核对，全部通过，无缺失文件）：**
- 入口：`MainActivity`（exported，MAIN/LAUNCHER）→ `TauriActivity.onCreate` → `PluginManager.onCreate` → `WryActivity.onCreate` → `Rust.onCreate`（JNI），链路完整
- `.so`：APK 内 `lib/arm64-v8a/libyiwei_ai_lib.so` 15,723,496 字节（strip 后），ELF 64-bit ARM aarch64，NEEDED 仅系统库（libandroid/libdl/liblog/libm/libc），动态导出 24 个 JNI 符号（含 `Java_me_yiwei_ai_Rust_onCreate` / `ipc`），LOAD 段对齐 0x4000（16 KB 页兼容）
- dex：8,195 个类，`MainActivity` / `TauriActivity` / `WryActivity` / `Rust` / `RustWebView` / `AccountSessionPlugin` / `AccountWebActivity` / `QrScannerActivity` / `PluginManager` / `EdgeToEdge` / `EmojiCompatInitializer` / `ProfileInstallReceiver` / `CoreComponentFactory` 均在
- assets：`index.html`（524 B，引 `/assets/index-*.js/css` 与 `/logos/app-logo.svg`）、`assets/index-MmKfVWnN.js`（163,024 B）、`assets/index-VoaiAP7P.css`（66,752 B）、`tauri.conf.json` 均齐全；`capabilities/manager.json` 存在
- 资源：`res/xml/file_paths.xml`、`res/xml/yiwei_network_security_config.xml` 均在；主题 `Theme.yiwei_ai`（Material3.DayNight.NoActionBar）正常；`android:extractNativeLibs` 本次已显式设 true
- Rust 启动：`setup` 里 `SessionManager::new` → `load_or_migrate_store` 对 accounts.json 缺失/损坏均有回退（不 panic）；`run_startup_tasks` 移动端分支只订阅事件；`invoke_handler` 含全部 manager 命令 + 5 个 `yiwei::*` 命令
- 前端首个 invoke 是 `get_manager_state`（`main.ts:6045`），失败只会白屏，不会让进程闪退

**最可能的闪退原因（按可能性排序，未定论，需 logcat 定夺）：**
1. **Rust `build().expect("error while building tauri application")` 启动时 panic**（`lib.rs:930`）：setup 里任何一步失败（`app_data_dir()`、`WebviewWindowBuilder.build()`、配置加载）都会直接 abort 进程，无 UI 提示。验证：`adb logcat -d | grep -i -E "panicked|SIGABRT|yiwei_ai_lib"`，找 `panicked at` 与 `error while building tauri application`。
2. **系统 WebView 缺失/被停用/版本过低**：Tauri 2.12 依赖系统 WebView 创建窗口；WebView 不可用 → 同样走到 1 的 panic。OPPO/ColorOS 上 WebView 由 Chrome 或 Android System WebView 提供，可被停用。验证：设置 → 应用 → Android System WebView（是否停用、版本号）；`adb shell dumpsys webviewupdate`；logcat 找 `WebViewFactory` / `MissingWebViewPackageException` / `chromium`。
3. **`.so` 加载失败（`UnsatisfiedLinkError` / dlopen 失败）**：静态检查全部通过（ABI arm64 与 Find X7 Ultra 一致、仅依赖系统库、16 KB 对齐），但无法排除安装损坏。验证：logcat 找 `dlopen failed` / `UnsatisfiedLinkError` / `cannot locate symbol`；`adb shell dumpsys package me.yiwei.ai | grep -i native`。
4. **手动 d8 打包漏类/资源错配**：静态检查关键类都在，但非核心类无法逐一排除。验证：logcat 找 `NoClassDefFoundError` / `ClassNotFoundException` / `Resources$NotFoundException` / `FATAL EXCEPTION`。
5. **OPPO/ColorOS 安装来源管控**：插件 Manifest 声明了 `REQUEST_INSTALL_PACKAGES`（应用内更新安装用）+ 未知来源侧载，ColorOS 安全中心可能把应用判为风险应用而拦截启动（通常有弹窗提示，用户描述为“打不开”时需区分是弹窗拦截还是无声闪退）。验证：启动时留意有无 ColorOS“安全防护/风险应用”弹窗；改用 `adb install -r` 安装后复测；设置 → 安全 → 应用安装保护。ColorOS 的“应用启动管理/应用速冻/后台限制”只影响后台，不会造成首次点开即闪退，已排除为首因。

**本次已修（无需等 logcat）：**
- network_security_config 文件名正式改名：`src-tauri/plugins/account-session/android/src/main/res/xml/maam_network_security_config.xml` → `yiwei_network_security_config.xml`；`build_apk.py` 里按名复制的兜底删除，改为断言校验（文件缺失/仍有 `maam_*` 时构建直接失败）。APK 内现仅含 `res/xml/yiwei_network_security_config.xml`，无任何 `maam_` 条目。
- `android:extractNativeLibs="true"`：`build_apk.py` 的 `merge_manifests()` 里每次合并时显式设置，排除部分 ROM 不解压 .so 的可能。
- `MainActivity.kt` 增加诊断（全部 try/catch 包裹，诊断本身绝不会导致闪退）：① Java 层未捕获异常写入 `cacheDir/yiwei-crash.log`（无需权限，用户无需 adb 即可提供）；② 启动前检查 `WebView.getCurrentWebViewPackage()`，若 WebView 不可用先弹 Toast 明示。注：Rust panic 是 native abort，Java handler 抓不到，只能看 logcat。

**仍需用户提供（无真机无法复现，闪退未定论）：** 手机型号（已知 OPPO Find X7 Ultra 待确认）与 Android/ColorOS 版本、点开后多久闪退、有无报错弹窗或 ColorOS 安全提示、最好一段 logcat：`adb logcat -d | grep -i -E "yiwei|tauri|AndroidRuntime"`。另可自查：设置 → 应用 → Android System WebView 是否停用及版本号；若之前装过旧版，先卸载干净再装新 APK。

### 构建环境变化（本次复核时）

- `/usr/lib/jvm/java-17-openjdk-amd64` 已不存在（VM 重建后系统盘 JDK 丢失），`build_apk.py` 写死的 java/keytool 路径失效，第一次重建在 kotlinc 阶段失败（`java: command not found`）。已改：脚本自动用工作区内持久 JDK `~/workspace/tools/android-build/jdk17`（`YIWEI_JDK17` 环境变量可覆盖），并把其 bin 目录加进 PATH（kotlinc/apksigner 都靠 PATH 找 java）；`/usr/lib/jvm` 仅作回退。另一次 `apt-get install openjdk-17-jdk-headless` 因运行期重启未完成、包未装上，不再重试（工作区 JDK 已够用）。
- 本次另发现：`dist/` 是 vite 构建产物，`public/logos/` 换图后必须重新 `npm run build` 才会同步进 `dist/logos/`，否则 APK 内 favicon 仍是旧图（第一次重建即踩中，二次验证已通过）。

---

## 2026-11-28 闪退修复执行（不用等 logcat 就能做的修）

用户 09:29 只回两个字“闪退”。本轮把上一轮排查出的可修项全部落地并重建 APK。
注意：上一轮“最可能原因第 1 条（Rust expect panic）”仍未被 logcat 证实或证伪，
本轮修的是“即使真是它、或即使不是它，都不应该再无声闪退”的防御层，
外加两个经 dex 级证实的缺类问题。真机复现仍需用户装新版验证。

### 新 APK

- 路径：`manual-build/out/yiwei-ai-debug.apk`
- 大小：约 23 MB（比上一版大 ~1 MB：补了 zxing core + emoji2 flatbuffer 类）
- SHA256：`b24e904c1a3c19710d27e9ca9a10a13fa7e39fa98cd080be1c5b5ddd63008aaa`
- 包名 `me.yiwei.ai`，versionCode 1000，versionName 0.1.0，label 一维AI，
  入口 `me.yiwei.ai.MainActivity`，arm64-v8a，targetSdk 36 / minSdk 24
- `apksigner verify` 通过（v2 + v3，1 个签名者，debug keystore）
- 图标确认未丢：APK 内 xxxhdpi 启动图标主色仍是景泰蓝 #1C5A8C，无旧亮蓝 #0047FF；
  前端 dist 已重新构建（`index-Dv9POc_7.js`），诊断入口在包内

### 1. Rust 侧启动降级（不再无声 abort）

- `src-tauri/src/startup_guard.rs`（新增）：`record_startup_failure`
  （写 `cacheDir/yiwei-startup-error.log`）+ `show_startup_error`
  （经 JNI 调 Kotlin 的 `YiweiStartupToast.showStartupError`，主线程 Looper 上弹
  AlertDialog“ 一维AI 无法启动”+ 原因 + “退出应用”按钮；全程 best-effort，
  提示本身绝不 panic）。
- `src-tauri/gen/android/app/src/main/java/me/yiwei/ai/YiweiStartupToast.kt`（新增）：
  Kotlin 侧对话框/Toast，全部 try/catch 包裹。
- `src-tauri/src/lib.rs`：
  - setup 里 `app_data_dir()?` 改成 match，失败时记日志 + 弹对话框后正常返回 Ok(())；
  - 移动端 `WebviewWindowBuilder::build()?` 改成 match，失败时同样降级，
    明示“系统 WebView 不可用……请检查 Chrome / Android System WebView 是否被停用、
    卸载或版本过低”，不再抛到 Builder::build；
  - 外层 `.expect("error while building tauri application")` 删除，改成
    `catch_unwind` + match：build 失败 / setup panic 时记日志 + 弹提示，
    再 `std::process::exit(2)` 正常退出（不是 SIGABRT，不会弹“应用已停止”）。
    退出前 sleep 3 秒给主线程 Looper 投递对话框的机会。
  - 实现细节：`ndk-context 0.1.1` 直接给 `vm()` / `context()`，
    不用自己按 ANativeActivity 布局取指针；`jni 0.21` + `ndk-context 0.1`
    已加为 Android-only 直接依赖（本来就是 tauri 的传递依赖，版本与
    Cargo.lock 一致，未引入新版本）；`cargo check --target aarch64-linux-android`
    通过（仅之前就有的 4 条 dead_code 警告）。
- 诚实说明：这个降级只能保证“失败时有提示、不是无声闪退”；WebView 真坏了，
  应用还是打不开——对话框就是告诉用户该去修 WebView。根因仍需 logcat 定夺。

### 2. 补缺失的依赖（dex 级证实，扫码/表情初始化会崩）

两个缺失都不是“推测”，是拿 dex 的 class_defs 逐个核对过的（字符串引用不算，
只看类定义在不在）：

- **zxing core 缺失**：`com.google.zxing:core:3.4.1` 不在 dex 里，
  `BarcodeFormat` / `MultiFormatReader` / `BitMatrix` 全缺——打开扫码
  （QrScannerActivity → DecoratedBarcodeView）必 NoClassDefFoundError。
  根因：`resolve_deps.py` 只认 `compile` / `runtime` 作用域，
  zxing-android-embedded 4.3.0 的 POM 里 core 是 `api` 作用域，被直接跳过。
  修：`api` / `implementation` 按 compile 处理。本次重跑解析器后
  core 3.4.1 已拉到，依赖总数 86 → 98 个 artifact（另拉到一批同类
  api 作用域传递依赖，如 kotlinx-coroutines 1.9.0）。
- **emoji2 flatbuffer 缺失**：`androidx/emoji2/text/flatbuffer/MetadataList` /
  `MetadataItem` 不在 dex 里，EmojiCompat 读字体元数据时会
  NoClassDefFoundError（EmojiCompatInitializer 在 dex 里，AppCompat 控件
  会懒触发 EmojiCompat 初始化——启动后不久闪退的另一条可能路径）。
  根因：emoji2 1.3.0 把这 49 个类放在 AAR 内嵌的 `libs/repackaged.jar` 里，
  `extract_aars()` 只解 `classes.jar`，内嵌 jar 被漏掉。
  修：`extract_aars()` 同时解 AAR 内的 `libs/*.jar`。
- `build_apk.py` 新增 `verify_dex_classes()`：打包后解析 dex 的 class_defs，
  9 个必备类（zxing 3 个、flatbuffer 2 个、DecoratedBarcodeView、
  EmojiCompatInitializer、MainActivity、YiweiStartupToast）缺一个构建就失败，
  不再等真机才发现。本次构建：`dex verification OK: 9 required classes
  defined (8514 total)`（上一版 8195 个类）。

### 3. 应用内“导出诊断日志”入口（设置页）

- 后端 `src-tauri/src/yiwei.rs` 新增 `yiwei_export_diagnostics` 命令，
  已在 `lib.rs` 的 invoke_handler 注册。内容：启动失败日志
  （yiwei-startup-error.log）+ Java 崩溃日志（yiwei-crash.log）+
  `logcat -d -t 2000` 里含关键词（yiwei/tauri/AndroidRuntime/WebView/
  chromium/EmojiCompat/zxing/FATAL/NoClassDefFound 等）的行；写进
  `cacheDir/yiwei-diagnostics-<ts>.log`，全文回给前端（截断 200KB）。
  Android 上应用无需 READ_LOGS 权限就能读自己的 logcat。
- 前端 `src/main.ts`：设置弹窗新增“诊断日志”区（仅移动端显示），
  “导出诊断日志”按钮 + “复制日志内容”按钮 + 只读日志框，复用现有
  invoke / clipboard / modal 状态模式。`npm run build` 通过
  （tsc + vite，`index-Dv9POc_7.js` 164.93 kB），APK 内 JS 已确认含
  `yiwei_export_diagnostics` 与 `diag-export-btn`。

### 构建过程记录

- `cargo build --target aarch64-linux-android` 首次失败：链接用了主机
  `/usr/bin/ld`（`Relocations in generic ELF (EM: 183)`）。本机没有
  `.cargo/config.toml` 配 linker，上一轮也没留下配置。修：显式指定
  `CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER` /
  `CC_aarch64_linux_android` 为 NDK 30 的 `aarch64-linux-android24-clang`
  后编过（.so 154MB 未 strip，打包时 strip 副本后 17.0MB）。
  注意：以后在本机编 Rust .so 必须带这组环境变量，否则必现同一链接错。
- 依赖解析器重跑耗时约 16 分钟（代理慢，多次 curl 重试），属正常。
- `npm run build` + `manual-build/build_apk.py`（build13）一次通过。

### 仍需用户真机验证（未变）

- 装新版后是否还闪退、点开后多久退、有无弹出“一维AI 无法启动”对话框；
- 若还闪退：设置 → 导出诊断日志 → 复制发回（不用接电脑跑 adb）；
  或仍可提供 `adb logcat -d | grep -i -E "yiwei|tauri|AndroidRuntime"`。
- 扫码（同步二维码）与表情相关路径之前没法测，新版补类后也请顺带试一下。

---

## 2026-12-08 合并上游 v0.6.0（ldjx7/multi-agent-account-manager）

- 基线验证（实测，非口径）：fork 底子是 **v0.2.4**（不是 v0.2.1）。证据：fork 与 v0.2.4 的逐文件差异远小于与 v0.2.1 的——`main.ts` 100 行 vs 239 行、`styles.css` 22 行 vs 112 行、`lib.rs` 79 行 vs 146 行、`session_manager.rs` 60 行 vs 204 行、`providers.rs` 0 行 vs 5 行。
- 上游 v0.2.4→v0.6.0：168 个文件，+95,594 / -15,443 行。新增：浏览器伴侣扩展（跳过，不在安卓范围）、代理池云同步与动态轮换、全局笔记本、外部消息通道、热更新多语言（`src/i18n.ts` + `src/locales/en.ts`）、Cue / 小豆 / Dot 三个新服务商、sing-box sidecar（桌面专属）、协议直连客户端（`protocol_*`）。
- 合并方法：三路合并（`git merge-file`，base=v0.2.4、ours=fork、theirs=v0.6.0）+ 全树重命名扫尾（`maam`/`叠号`/`com.ldjx` → `yiwei`/`一维AI`/`me.yiwei.ai`，含注入 JS 的 `__maam*` 全局变量、`MAAM_*` 环境变量、localStorage 键、同步文件名与 URI scheme）。上游把 `session_manager.rs` 里的 `export_sync_bundle` 整体移位、`render()` 重构成微信式三 tab（消息/联系人/我），导致三路合并出现错位冲突，逐处人工处理，未整文件覆盖。
- 一维AI 定制全部保留：包名 `me.yiwei.ai`、应用名一维AI、景泰蓝 `#1C5A8C` + Noto Sans SC + 双主题、额度总览看板（改挂到移动端“我”页顶部，旧版 middle-column 已不存在）、健康检查、自动批准守则、PBKDF2+AES-GCM 加密备份、指纹/PIN 应用锁、`startup_guard` 启动降级（`catch_unwind` + 原生对话框，不再 `expect`）、中转默认地址仍为空、`yiwei-sync.yiwei` / `yiwei-sync://` 命名。另修复一处旧问题：6 个 `yiwei::*` 命令此前未进 `build.rs` APP_COMMANDS 与 capability，本次已补齐（此前前端 invoke 会被能力系统拒绝）。
- 代理（v0.6.0 实测结论，见 README）：`SUPPORTS_ACCOUNT_PROXY` 改为全平台 `true`；Android 上打开带代理的账号时经 `ProxyController.setProxyOverride` 挂全局代理、关闭时清除——**不是每 profile 独立代理**，同时开两个账号后开的会覆盖先开的；不支持带 `user:pass@` 的代理；sing-box 动态轮换与 TUN 是桌面专属，Android 上为空实现。
- 新功能上安卓评估：全局笔记本（纯 Rust + 前端，可用；入口在“我”页）；外部消息通道（`im_channel` 模块 `cfg(desktop)`，Android 上命令为占位返回，设置页入口在移动端不展示/不可用）；热更新多语言（纯前端，可用，中文为源语言、英文走 `locales/en.ts`）；Cue / 小豆 / Dot（WebView 账号流程与 Muse/Hark 同路，OAuth 回调经新增的 `OAuthCallbackActivity`，scheme 为 `hark-desktop` / `cue` / `cuedev`）。
- 跳过（有意）：`browser-extension/`、桌面设置弹窗与 `tauri.desktop.conf.json`、iOS 全屏适配与 iOS 插件/图标、`scripts/fetch-sing-box.mjs`、上游作者的社区/赞助图片与 `community.json`、`docs/screenshots/` 新增截图、`.github/workflows/release.yml`（桌面发布流，fork 已删）。
- 验证：`npm run build`（tsc + vite）通过，`dist` 含一维看板与 `yiwei_export_diagnostics`；`cargo check --target aarch64-linux-android` 通过，仅 8 条上游代码的 dead_code 警告；`Cargo.lock` 已更新（新依赖 `serde_yaml` / `snow` / `futures-util` / `tauri-plugin-notification` / `reqwest` rustls / `tokio-tungstenite` / `rustls` / `webpki-roots`）；`package-lock.json` 已更新（新增 `pdfjs-dist`）。
- 未做（下一阶段）：闪退修复补丁（`fix-build-apk.patch`，R 类缺失）未应用；Liquid Glass 未做；未重建 APK。Kotlin 侧（插件 4 个文件 + 新增 `OAuthCallbackActivity.kt`）合并零冲突，但未单独编译验证，随下一阶段重建 APK 时验证。
- 构建环境备注：本次 `cargo check` 需补 `AR_aarch64_linux_android` / `RANLIB_aarch64_linux_android` 指向 NDK 的 `llvm-ar` / `llvm-ranlib`（NDK 30 没有 `aarch64-linux-android-ar`；新依赖 `aws-lc-rs` 的 cc-rs 构建需要 `ar`）。

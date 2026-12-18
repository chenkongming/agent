# 客户端自动更新方案

本文记录中能拾贝桌面客户端的自动更新实现链路、发布要求，以及当前版本中隐藏该功能的开关。

当前状态：**自动更新默认开启**。启动后会检查更新源，发现新版本后在后台下载，下载完成再提示“立即更新”。一次启动要关掉时，设置 `CECWAGENT_DESKTOP_SHOW_UPDATES=0` 或加上 `--no-auto-updates`。

## 1. 实现链路

自动更新由四层组成：

```text
构建发布 feed
  → 主进程更新策略
    → 渲染层更新状态
      → 入口展示与安装
```

### 1.1 构建发布层

关键文件：

- `electron-builder.config.cjs`
- `update-feed.cjs`
- `scripts/write-build-stamp.mjs`
- `scripts/releases/*`
- `scripts/bundles/release_artifacts.py`

打包时 electron-builder 根据 `publish` 配置生成 `app-update.yml`，客户端据此知道从哪个地址检查更新。

当前配置读取专用环境变量：

```js
const publicUrl = feedContract.feedBaseUrl(process.env.CECWAGENT_UPDATE_URL)
```

含义：

- 设置 `CECWAGENT_UPDATE_URL` 时，使用自有静态更新源；
- 未设置时，回退到配置的 GitHub Releases provider；
- 不继承上游客户端的更新地址。

`update-feed.cjs` 负责计算并校验 feed 路径，例如 macOS：

```text
releases/darwin/stable/stable-mac.yml
releases/darwin/canary/canary-mac.yml
```

该地址必须是 canonical HTTPS base，不能带 query、hash、用户名或密码。

### 1.2 主进程策略层

关键文件：

- `electron/main.ts`
- `electron/preload.ts`
- `electron/updater/*`
- `electron/app-updater.ts`
- `hermes_cli/desktop_update_feed.py`（服务端决策纯逻辑）
- `hermes_cli/web_routers/desktop_update.py`（`/api/update/check`）

渲染层不直接访问更新源，而是通过 IPC：

```ts
ipcMain.handle('hermes:updates:check', ...)
ipcMain.handle('hermes:updates:apply', ...)
```

preload 暴露：

```ts
updates: {
  check: opts => ipcRenderer.invoke('hermes:updates:check', opts),
  apply: opts => ipcRenderer.invoke('hermes:updates:apply', opts),
  onProgress: callback => ipcRenderer.on('hermes:updates:progress', ...)
}
```

主进程根据安装 stamp 的 `updateMechanism` 选择策略：

| stamp | 平台 | 更新策略 |
| --- | --- | --- |
| `electron-updater` | macOS | `MacUpdater` / Squirrel.Mac |
| `electron-updater` | Linux AppImage | AppImage strategy |
| `electron-updater` | Windows NSIS | NSIS strategy（`NsisUpdater`） |
| `app-installer` | Windows MSIX | App Installer（构建时 `CECWAGENT_WIN_UPDATE_MECHANISM=app-installer`） |
| `microsoft-store` | Windows | Microsoft Store |
| `self` | 源码安装 | git checkout 更新 |
| `external` | commit build / 外部管理安装 | 应用内不更新 |

macOS 更新策略位于：

- `electron/updater/mac.ts`
- `electron/updater/mac-client.ts`

Windows NSIS 更新策略位于：

- `electron/updater/nsis.ts` — 纯逻辑：版本检测、下载、安装、失败提示、配置保留不变量
- `electron/updater/nsis-client.ts` — 构造 `NsisUpdater`、配置 feed、警告 userData 与安装目录重叠

NSIS 链路：

1. `check()` 读取 feed 的 `latest.yml`（stable channel）或 `<channel>.yml`；
2. `prepare()` 后台下载 Setup.exe。当前安装包没有 Authenticode 签名，`nsis-client.ts` 关闭了 Windows 签名校验；electron-updater 仍会拒绝 sha512 与 feed 描述不符的文件，并核对 blockmap；
3. `apply()` 先停后端，再 `quitAndInstall()` 静默替换安装目录文件并重启；
4. 下载或安装失败时发出 `stage: 'error'` 进度，渲染层显示中文“更新未完成”浮层（配置数据不丢失）。

配置（二选一）：

- 构建期：`CECWAGENT_UPDATE_URL=https://更新域名/cecwagent`，electron-builder 把 feed 地址写进 `app-update.yml`；
- 运行期：`config.yaml` 的 `updates.desktop_feed_base_url`，由 `resolveDesktopFeedBaseUrl()` 读取并覆盖。

feed 地址必须是规范 HTTPS base（或 loopback HTTP 用于本地验证），不能带 query/hash/凭据。发布目录需放 `latest.yml`、`cecwagent-<版本>-win-x64.exe` 及对应 `.exe.blockmap`，三者 hash/size 必须一致，版本号严格递增。

**配置保留**：NSIS 只替换安装目录文件；`config.yaml`、`.env`、`SOUL.md`、`state.db` 位于 Electron userData（`%APPDATA%\cecwagent` 或 `CECWAGENT_DESKTOP_USER_DATA_DIR`），默认不在安装目录内，因此升级不会删除配置。`nsisConfigSurvivesUpdate()` 在运行期校验两者不重叠；若重叠会写警告日志并拒绝声称配置安全。

应用流程：

1. 再检查一次版本；
2. 下载更新包；
3. 校验签名、hash 与 blockmap；
4. 检查 App 是否位于只读位置，例如 DMG 或 AppTranslocation；
5. 停止客户端自己启动的后端；
6. 调用 `quitAndInstall()`；
7. 由系统替换安装包并重启。

打开自动更新后，检查发现新版本会触发后台 prestage 预下载；下载与提示行为见 §1.2.2。

#### 1.2.1 服务端决策模式

bundled Windows 客户端可以使用 Webapp 服务决定版本，而不再读取静态 `latest.yml`。链路为：

```text
桌面端 POST /api/update/check
  → Webapp 读取 updates.desktop_update_releases
  → 按版本/渠道/平台/架构返回决策
  → electron-updater 按 downloadUrl + sha512 下载并校验
  → NSIS 静默安装
```

服务端（例如 `192.168.7.43` 上的 Webapp）配置：

```yaml
updates:
  desktop_update_releases:
    - version: 1.0.1
      channel: stable          # stable / canary / beta
      platform: win32
      arch: x64
      download_url: http://192.168.7.43:9119/releases/cecwagent-1.0.1-win-x64.exe
      sha512: <安装包的 base64 sha512>
      size: 12345678
      release_notes: 修复更新提示
      mandatory: false
      enabled: true
```

桌面端本机 `config.yaml` 配置：

```yaml
updates:
  desktop_update_check_url: http://192.168.7.43:9119/api/update/check
```

请求体：

```json
{
  "currentVersion": "1.0.0",
  "channel": "stable",
  "platform": "win32",
  "arch": "x64"
}
```

响应体：

```json
{
  "updateAvailable": true,
  "targetVersion": "1.0.1",
  "downloadUrl": "http://192.168.7.43:9119/releases/cecwagent-1.0.1-win-x64.exe",
  "sha512": "<base64>",
  "size": 12345678,
  "releaseNotes": "修复更新提示",
  "mandatory": false,
  "reason": "newer_release"
}
```

接口是只读 public 接口，只返回管理员配置的发布元数据，不需要登录态；桌面端可在登录前完成检查。非 HTTPS 地址仅允许回环或 RFC1918 内网 IP，避免公网明文下发安装包。服务端决策模式下关闭 differential download，不依赖旧版本 blockmap；仍需 `sha512` 校验。`blockmap_url` 可配置但客户端当前不使用。

Channel build（`.msixbundle` + `.appinstaller`）继续走原有 pinned feed；`desktop_update_check_url` 只影响 bundled 的 electron-updater 路径。

#### 1.2.2 后台预下载与“立即更新”提示

打开自动更新开关后，体验与 Hermes / Workbuddy 一致：检查到新版本后不等待用户点击，立即由 `PrestageController` 在后台调用 `strategy.prepare()` 下载安装包。

- `prestageStatus: 'staging'`：下载进行中，不弹 toast，不打断用户当前工作；
- `prestageStatus: 'ready'`：渲染层收到 `hermes:updates:status` 补丁，弹出“新版本已下载 / 立即更新”；点击后调用 `startActiveUpdate('client')` 直接安装；
- `prestageSupported: false` 或预下载失败：回退到原有的“有可用更新 / 查看更新内容”提示，仍可打开更新浮层手动处理；
- 关闭自动更新开关时，后台检查、预下载和上述 toast 全部不启动。

关键文件：

- `electron/updater/prestage-controller.ts` — 后台预下载状态机；
- `src/store/update-signal.ts` — 把 `ready` 映射为更新信号的 `ready` 阶段；
- `src/store/updates.ts` — `ingestUpdateStatusPatch()` 在预下载落地后触发提示，`maybeNotifyUpdateAvailable()` 选择“立即更新”或“查看更新内容”；
- `src/i18n/zh.ts` / `src/i18n/en.ts` — “新版本已下载”文案。

当前实现是“自动下载 + 明确提示 + 用户点击更新”，不是完全无人值守的静默安装。

### 1.3 渲染层状态

关键文件：

- `src/store/updates.ts`
- `src/store/update-signal.ts`

启动轮询：

```ts
export const BACKGROUND_UPDATE_CHECK_MS = 24 * 60 * 60 * 1000
```

`startUpdatePoller()` 启动后立即检查，此后每 24 小时或窗口重新获得焦点时检查。

检查结果写入：

```ts
$updateStatus
$backendUpdateStatus
$updateApply
$backendUpdateApply
```

`$updateSignal` 把它们收敛为：

```ts
type UpdateSignal =
  | { phase: 'available'; target: UpdateTarget; news: string }
  | { phase: 'ready'; target: UpdateTarget; news: string }
  | { phase: 'installing'; target: UpdateTarget; stage: DesktopUpdateStage }
```

当 feed 返回新版本，且不是 Cloud 托管、没有正在安装时，就产生“有可用更新”状态。

### 1.4 展示与安装入口

同一状态被多个入口复用：

- 通知 toast：`notifications.updateReadyTitle`
- 发现页卡片：`src/app/discovery/discovery-copy.ts`
- 左侧 rail：`src/app/redesign/portal-update-row.tsx`
- 命令面板：`src/app/command-palette/use-update-row-label.ts`
- 设置页：`src/app/settings/about-settings.tsx`
- 原生菜单：`electron/main.ts` 中的 `Check for Updates…`
- 更新浮层：`src/app/updates-overlay.tsx`

点击更新后调用：

```ts
startActiveUpdate()
applyUpdates()
```

最终进入主进程的 `hermes:updates:apply`，并流式回传 `hermes:updates:progress`。

## 2. 发布要求

### 2.1 更新源

推荐自有 generic feed：

```bash
CECWAGENT_UPDATE_URL=https://updates.example.com/cecwagent
```

### 2.2 macOS

需要发布：

```text
releases/darwin/stable/stable-mac.yml
releases/tag/vX.Y.Z/<artifact>-mac-arm64.zip
releases/tag/vX.Y.Z/<artifact>-mac-arm64.dmg
releases/tag/vX.Y.Z/<artifact>-mac-arm64.zip.blockmap
releases/tag/vX.Y.Z/<artifact>-mac-arm64.dmg.blockmap
```

要求：

- Developer ID 签名；
- notarize；
- staple；
- feed 中 hash、size 与实际产物一致；
- 版本号严格递增。

### 2.3 Windows

当前 `electron-builder.config.cjs` 的 Windows target 是 NSIS：

```js
target: ['nsis']
```

`scripts/write-build-stamp.mjs` 对 `bundled` 构建的 Windows 平台默认写入 `electron-updater`（与当前 NSIS target 一致）。Channel build 发布的是 `.msixbundle`，保持 `app-installer`；独立 MSIX 构建需在构建时显式设置：

```bash
CECWAGENT_WIN_UPDATE_MECHANISM=app-installer
```

两条路径的发布要求：

- App Installer / MSIX：产出 `.appinstaller` / `.msixbundle`，stamp 为 `app-installer`；
- NSIS：发布 `latest.yml`、`.exe` 和 `.exe.blockmap`，stamp 为 `electron-updater`。

### 2.4 Linux

AppImage 走 `electron-updater`；非 AppImage 包走 `external`，应用内不更新。

## 3. 开关

自动更新 UI 由集中开关控制，**默认开启**。

### 3.1 主进程

`electron/feature-flags.ts`：

```ts
autoUpdates: ({ argv, env }) => autoUpdatesEnabled({ argv, env })
```

`CECWAGENT_DESKTOP_SHOW_UPDATES=1` 或 `--auto-updates` 强制开启。`CECWAGENT_DESKTOP_SHOW_UPDATES=0` 或 `--no-auto-updates` 关闭这一次启动。

`electron/main.ts` 的原生菜单据此决定是否加入 `Check for Updates…`。

### 3.2 preload 与类型

`electron/preload.ts` 向渲染层暴露：

```ts
autoUpdatesEnabled: launchFlags?.autoUpdates === true
```

`src/global.d.ts` 增加：

```ts
autoUpdatesEnabled?: boolean
```

### 3.3 渲染层

新增：

```ts
src/store/auto-updates-flag.ts
```

`$autoUpdatesEnabled` 为 `false` 时：

- 不启动后台检查；
- 不弹更新通知；
- 不打开更新浮层；
- 不显示侧边栏、发现页、命令面板、设置页中的更新入口；
- `checkUpdates()`、`checkBackendUpdates()`、`applyUpdates()`、`applyBackendUpdate()` 直接返回，不执行真实更新动作。

浏览器环境或单元测试中没有 bridge 时保持默认可用，避免旧 bridge 或测试环境误判。

### 3.4 这一次启动关掉或强制打开

默认就是开的。关掉这一次启动：

```bash
CECWAGENT_DESKTOP_SHOW_UPDATES=0
```

或：

```bash
--no-auto-updates
```

`CECWAGENT_DESKTOP_SHOW_UPDATES=1` 或 `--auto-updates` 强制打开（即使同时带了关闭开关）。仍需完成第 2 节的发布配置，否则只能看到入口，无法真正收到更新。

## 4. 验收

### 4.1 关闭状态

用 `CECWAGENT_DESKTOP_SHOW_UPDATES=0` 或 `--no-auto-updates` 启动：

- 无“有可用更新”提示；
- 侧边栏无更新行；
- 发现页无更新卡片；
- 命令面板无更新项；
- 设置页不显示更新区；
- 原生菜单无 `Check for Updates…`；
- 日志中不发起 feed 检查请求。

### 4.2 开启状态

普通启动（或带 `CECWAGENT_DESKTOP_SHOW_UPDATES=1` / `--auto-updates`）：

- feed 有新版本时后台预下载，下载中不弹通知；
- 下载完成后自动显示“新版本已下载”，按钮为“立即更新”；
- 点击后立即进入安装链路：校验、停止后端、静默安装与自动重启；
- 预下载不可用时仍显示“有可用更新”，可从浮层手动更新；
- 重启后不再重复提示同一版本。

### 4.3 自动化测试

相关测试：

- `electron/feature-flags.test.ts`
- `e2e/update/app-update.spec.ts`
- `e2e/update/update-concurrency.spec.ts`
- `electron/updater/*.test.ts`
- `electron/updater/nsis.test.ts` — NSIS 版本检测、下载、安装、失败提示、配置保留不变量
- `electron/updater/nsis-client.test.ts` — win32 构造 NSIS updater、服务端决策接入、pinned channel feed 保持
- `electron/updater/server-decision.test.ts` — 决策响应解析、地址校验、electron-updater 信息转换
- `electron/updater/electron-updater-client.test.ts` — win32 路由到 NSIS 而非 macOS
- `hermes_cli/test_desktop_update_server_decision.py` — 服务端版本比较、配置校验与 `/api/update/check` 路由
- `src/store/updates.test.ts` — 后台预下载 `staging` 静默、`ready` 后显示“已下载”提示、点击后进入更新流程
- `scripts/write-build-stamp.test.mjs` — win32 stamp 默认为 NSIS，channel/MSIX 保持 App Installer

单元测试只能验证策略逻辑；真实签名包的替换仍需用旧版本 → 新版本的实际安装升级来验收。

### 4.4 Windows NSIS 验收步骤（旧版本升级 / 配置保留 / 失败提示）

1. **准备 feed**：在 HTTPS 静态源放 `latest.yml`、旧版与新版 Setup.exe 及 `.exe.blockmap`。
2. **安装旧版**：用 NSIS 安装包安装旧版本，设置账号、模型、主题等配置，记录 `%APPDATA%\cecwagent\config.yaml` 的 hash。
3. **配置源**：设置 `updates.desktop_feed_base_url`。自动更新默认开启，直接启动即可；只有要关掉时才加 `CECWAGENT_DESKTOP_SHOW_UPDATES=0`。
4. **版本检测与后台下载**：启动后自动检查到新版本，后台开始下载；此时不弹通知，About 页/浮层可看到新版本号与更新说明。
5. **提示与安装**：下载完成后自动弹出“新版本已下载”，点“立即更新”，观察后端停止、静默安装与自动重启。
6. **配置保留**：重启后比对 `config.yaml` hash 不变，账号/会话/模型配置仍在。
7. **失败提示**：把 feed 的 `.exe` 改名或改坏 blockmap 再检查一次，浮层应显示“更新未完成”，且旧版本仍可用、配置未丢失。
8. **不重复提示**：升级完成后再次检查，不应再提示同一版本。

服务端决策模式可把第 1 步改成：在 Webapp 的 `updates.desktop_update_releases` 配置新版与 `sha512`，并在桌面端配置 `updates.desktop_update_check_url`；先直接请求 `/api/update/check` 确认返回 `updateAvailable: true`，再执行第 2、4、5、6、7、8 步。若服务端返回 `updateAvailable: false` 或下载文件的 sha512 与配置不一致，应看到明确的失败提示且旧版配置保持不变。

自动化无法覆盖真实 NSIS 静默替换（需签名与安装权限），以上 2/5/6/7 步需在有签名产物的 Windows 机器上人工执行。

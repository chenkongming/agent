# 客户端自动更新方案

本文记录中能拾贝桌面客户端的自动更新实现链路、发布要求，以及当前版本中隐藏该功能的开关。

当前状态：**更新能力保留在代码中，但默认隐藏**。用户侧看不到“有可用更新”、通知、侧边栏入口、命令面板入口、系统菜单入口和设置页更新区；后台检查也不会启动。需要恢复时，通过启动参数或环境变量显式打开。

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
| `app-installer` | Windows | App Installer |
| `microsoft-store` | Windows | Microsoft Store |
| `self` | 源码安装 | git checkout 更新 |
| `external` | commit build / 外部管理安装 | 应用内不更新 |

macOS 更新策略位于：

- `electron/updater/mac.ts`
- `electron/updater/mac-client.ts`

应用流程：

1. 再检查一次版本；
2. 下载更新包；
3. 校验签名、hash 与 blockmap；
4. 检查 App 是否位于只读位置，例如 DMG 或 AppTranslocation；
5. 停止客户端自己启动的后端；
6. 调用 `quitAndInstall()`；
7. 由系统替换安装包并重启。

检查不会自动下载；下载只发生在用户点击更新或后台 prestage 时。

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

但 `scripts/write-build-stamp.mjs` 对 `bundled` 构建的 Windows 平台写入的是：

```js
updateMechanism: 'app-installer'
```

这里必须在正式启用更新前统一：

- 走 App Installer / MSIX：产出 `.appinstaller` / `.msixbundle`，stamp 保持 `app-installer`；
- 走 NSIS：发布 `latest.yml` 和 `.exe.blockmap`，stamp 改为 `electron-updater`。

### 2.4 Linux

AppImage 走 `electron-updater`；非 AppImage 包走 `external`，应用内不更新。

## 3. 当前隐藏方案

自动更新 UI 由集中开关控制，**默认隐藏**。

### 3.1 主进程

`electron/feature-flags.ts` 新增：

```ts
autoUpdates: ({ argv, env }) =>
  env?.CECWAGENT_DESKTOP_SHOW_UPDATES === '1' || argv.includes('--auto-updates')
```

默认值为 `false`。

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

### 3.4 显式恢复

启动时任选一种方式：

```bash
CECWAGENT_DESKTOP_SHOW_UPDATES=1
```

或：

```bash
--auto-updates
```

恢复后仍需完成第 2 节的发布配置，否则只能看到入口，无法真正收到更新。

## 4. 验收

### 4.1 隐藏状态

启动时不带开关：

- 无“有可用更新”提示；
- 侧边栏无更新行；
- 发现页无更新卡片；
- 命令面板无更新项；
- 设置页不显示更新区；
- 原生菜单无 `Check for Updates…`；
- 日志中不发起 feed 检查请求。

### 4.2 开启状态

带 `CECWAGENT_DESKTOP_SHOW_UPDATES=1` 或 `--auto-updates` 启动：

- feed 有新版本时显示入口；
- 点击后进入更新浮层；
- 下载、校验、停止后端、重启链路正常；
- 重启后不再重复提示同一版本。

### 4.3 自动化测试

相关测试：

- `electron/feature-flags.test.ts`
- `e2e/update/app-update.spec.ts`
- `e2e/update/update-concurrency.spec.ts`
- `electron/updater/*.test.ts`

单元测试只能验证策略逻辑；真实签名包的替换仍需用旧版本 → 新版本的实际安装升级来验收。

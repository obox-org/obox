# obox 安全沙箱、权限体系与运行时边界架构设计

本文档描述 **obox** 的多层安全沙箱架构、仿 iOS / Android 风格的运行时权限系统、N-API 与 Python 运行时安全边界分析、Rust N-API 异步文件加速、SSH/SFTP 远程选择器以及个性化窗口定制架构。

---

## 1. 总体安全分层架构

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                           Renderer (Workbench UI)                            │
│  • 扩展微前端运行在 sandboxed iframe 中，通过 postMessage RPC 访问受控 window.obox  │
│  • Settings → 安全与权限面板：按扩展粒度查看/修改/重置权限与审计日志                 │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ Context-Isolated Preload IPC (window.electronAPI)
┌───────────────────────────────▼──────────────────────────────────────────────┐
│                         Electron Main Capability Broker                      │
│  ┌────────────────────────┐  ┌─────────────────────┐  ┌────────────────────┐ │
│  │  PermissionManager     │  │  ExtensionFsGuard   │  │  NetProxy Guard    │ │
│  │  • 15项内置系统权限      │  │  • 扩展目录/存储目录 │  │  • 屏蔽内部环回桥端口 │ │
│  │  • Android 动态权限注册  │  │    零弹窗直接放行   │  │  • 屏蔽 169.254/fe80 │ │
│  │  • 5种模式 + 审计日志    │  │  • Rust 规范路径解析 │  │  • NET_LOCAL 门控    │ │
│  └───────────┬────────────┘  └──────────┬──────────┘  └─────────┬──────────┘ │
│              │                          │                       │            │
│  ┌───────────▼──────────────────────────▼───────────────────────▼──────────┐ │
│  │            Node.js Extension Sandbox (nodeExtensionSandbox.ts)          │ │
│  │  • node:vm 独立上下文 + codeGeneration:{ strings:false, wasm:false }     │ │
│  │  • 严格 VM 域隔离膜（不暴露宿主函数/Promise/Error/构造函数原型链）          │ │
│  │  • 禁止 require('fs'|'net'|'child_process'|'*.node')，定时器限流         │ │
│  └─────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│  ┌──────────────────────────┐  ┌───────────────────────────────────────────┐ │
│  │  Rust N-API (obox-napi)  │  │  Python 3.14t Subprocess (pythonExtHost)  │ │
│  │  • 异步 Tokio/AsyncTask   │  │  • os.path.commonpath + realpath 隔离      │ │
│  │    文件读写/复制/移动      │  │  • sys.addaudithook 拦截 open/Popen/socket│ │
│  │  • canonicalizePathWithTail│  │  • Paramiko SFTP (shell: false)           │ │
│  └──────────────────────────┘  └───────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Node.js 扩展沙箱（`src/main/sandbox/nodeExtensionSandbox.ts`）

所有第三方 JS/TS 扩展的生命周期入口（`extensions.js` / `main`）均在 Electron 主进程的隔离 `node:vm` 沙箱中执行，而非在渲染进程执行 `new Function(...)`：

1. **禁止动态代码生成**：创建上下文时强制启用 `codeGeneration: { strings: false, wasm: false }`，禁用 `eval`、`new Function` 与未授权 WebAssembly 编译。
2. **裁剪宿主全局对象**：彻底屏蔽 `process`、`Buffer`、`global`、`fetch`、`WebAssembly`；自定义 `require()` 仅允许导入 `@obox/api` / `obox`，阻断所有 Node 内置模块（`fs`、`child_process`、`net`、`http`、`os`）与 `.node` 原生插件。
3. **严格 VM 域隔离膜（Membrane）**：宿主 API 树通过不透明句柄表与 JSON 序列化在 VM 内部重建，所有暴露给扩展的函数、返回对象、`Promise`、`Error` 以及工具类（`URL`、`TextEncoder`、`TextDecoder`）均严格属于 VM 域内部对象，彻底阻断 `hostFn.constructor.constructor("return process")()`、`err.constructor.constructor(...)` 等跨 Realm 原型链逃逸。
4. **资源边界与回收**：限制单扩展定时器数量上限与执行超时，在 `deactivate()` 时自动清理全部定时器、事件订阅与注册命令。

---

## 3. iOS / Android 风格运行时权限体系（`src/main/system/permissionManager.ts`）

### 3.1 免授权白名单目录（零弹窗）
扩展对以下两个目录的 `obox.workspace.fs.*` 操作**无需申请权限、永不弹窗**：
1. 扩展自身安装目录：`<extensionDir>`（含 `<extensionDir>/storage/` 与 `<extensionDir>/data/`，但禁止删除根目录本身）。
2. 扩展专属存储目录：`~/obox/storage/<extensionId>`。

除上述两个目录之外的任何外部文件/目录读写（包括符号链接逃逸、兄弟前缀目录拼接）均受 `FS_READ` / `FS_WRITE` 权限与按次确认保护。

### 3.2 内置 15 项系统权限（`OBOX_PERMISSIONS`）
- **文件系统**：`obox.permission.FS_READ`、`obox.permission.FS_WRITE`
- **网络与远程**：`obox.permission.NET_ACCESS`、`obox.permission.NET_LOCAL`、`obox.permission.SSH_SFTP`
- **AI 与计算**：`obox.permission.AI_CHAT`、`obox.permission.PYTHON_EXEC`、`obox.permission.PYTHON_PIP`、`obox.permission.NATIVE_EXEC`
- **系统与剪贴板**：`obox.permission.CLIPBOARD_READ`、`obox.permission.CLIPBOARD_WRITE`、`obox.permission.NOTIFICATIONS`、`obox.permission.SHELL_OPEN`
- **窗口与交互**：`obox.permission.WINDOW_CREATE`、`obox.permission.WINDOW_CUSTOMIZE`

### 3.3 授权策略模式（仿 iOS / Android）
- `allow_always`（始终允许，持久化保存）
- `allow_while_using`（仅本次使用期间允许，重启后失效）
- `allow_once`（仅本次允许，用完即失效）
- `ask`（每次询问，默认安全策略）
- `deny`（拒绝）

### 3.4 Android 风格权限注册与动态申请 API（`obox.permissions`）
- 声明式：在 `manifest.json` 中声明 `permissions: string[]` 与 `customPermissions: CustomPermissionManifestItem[]`。
- 编程式：
  - `obox.permissions.registerPermission(def)`（动态注册自定义权限；不可覆盖内置权限，不可覆盖其他扩展已注册的权限，默认模式强制收敛至 `ask`/`deny`）
  - `obox.permissions.checkPermission(permission)`
  - `obox.permissions.requestPermission(permission, rationale?)`
  - `obox.permissions.requestPermissions(permissions[], rationale?)`
  - `obox.permissions.shouldShowRequestPermissionRationale(permission)`
  - `obox.permissions.getGrantedPermissions()`
- 管理界面：**设置 → 安全与权限**（`extensions/settings/src/PermissionsSettingsPanel.tsx`）支持逐扩展查看免授权目录说明、按分组切换权限策略、一键重置默认权限并查看最近权限审计记录。

---

## 4. N-API 与 Python 安全边界深度分析

**核心问题：能否在 Node.js 沙箱里限制 N-API 和 Python 的能力，将它们纳入 Node 沙箱统一管理？**

| 运行时类型 | 能否被 Node `node:vm` 沙箱直接纳管 | 当前已实现的控制机制 | 安全边界与诚实说明 |
| :--- | :--- | :--- | :--- |
| **JS/TS 扩展调用宿主 N-API (`obox.native.*`) 与 Python (`obox.python.*`)** | **可以完全纳管** | 沙箱彻底禁止 `require('*.node')` 与 `child_process`；所有对宿主 N-API、Python 3.14t、`pip`、SFTP 的调用必须经过主进程 Capability Broker，并受 `PermissionManager`（`NATIVE_EXEC` / `PYTHON_EXEC` / `PYTHON_PIP` / `SSH_SFTP`）与 `ExtensionFsGuard` 严格门控。 | 第三方 JS/TS 代码无法绕过权限系统直接触发任何 N-API 或 Python 能力。 |
| **原生 Python 扩展 (`runtime: "python"`, `.py`/`.pyd`/`.so`)** | **通过子进程 + Broker + Audit Hook 联合纳管** | 运行在独立 Python 子进程（`pythonExtHost.ts`）；使用 `os.path.realpath` + `os.path.commonpath` 修复路径前缀绕过；注入 `sys.addaudithook` 拦截 `open`、`os.remove/rename/rmdir`、`shutil.*`、`subprocess.Popen`、`os.system/exec/spawn`、`socket.connect` 并实时对照 `PermissionManager` 已授权限列表放行或抛出 `PermissionError`。 | Python 层审计钩子能有效阻断常规 Python 代码越权；但若原生扩展包含恶意编译 C 扩展或直接调用 `ctypes` 发起底层系统调用，可绕过解释器层 `sys.addaudithook`。 |
| **原生 Rust 扩展 (`runtime: "rust"`, `index.dll`/`.so`/`.dylib`)** | **无法仅靠 JS `node:vm` 拦截底层系统调用** | 宿主回调（`obox.net` / `obox.ai` / `obox.workspace.fs` / `obox.permissions`）均经鉴权环回桥由主进程 `PermissionManager` + `ExtensionFsGuard` 统一治理；N-API 宿主库本身由主进程可信代码独占加载。 | 编译后的原生机器码运行在 OS 进程地址空间内，JS 沙箱无法拦截其直接发起的 OS syscall。对不可信原生二进制的完全隔离需依赖操作系统级沙箱（Windows AppContainer / Job Object、macOS Seatbelt、Linux Landlock + seccomp），建议将其作为后续原生隔离演进方向。 |

---

## 5. Rust N-API 异步文件操作优化（`libs/fs-ops` & `libs/napi`）

为避免同步文件读写阻塞主进程事件循环，在 `libs/fs-ops` 与 `libs/napi` 中新增了基于 N-API `AsyncTask` 的异步文件原语：
- `fsReadTextAsync` / `fsWriteTextAsync` / `fsReadBase64Async` / `fsWriteBase64Async`
- `fsStatAsync` / `fsReadDirAsync` / `fsMkdirAsync` / `fsDeleteAsync`
- `fsCopyAsync` / `fsMoveAsync`（跨设备回退 copy + remove）
- `canonicalizePathWithTail`（将已有最长祖先路径解析真实符号链接后再安全拼接未创建子路径，供 `fsGuard.ts` 快速判断路径边界）

所有 IPC 文件操作在 `src/main/ipc/systemIpc.ts` 中优先走 Rust N-API 异步任务，在无原生二进制的 Web/开发环境下自动无感降级到 `fs.promises`。

---

## 6. 远程 SSH/SFTP 选择器与个性化窗口定制

- **远程 SSH/SFTP 选择器**：`obox.window.showRemoteOpenDialog(options)` 与 `obox.window.showRemoteDirectoryDialog(options)` 由 `src/main/system/sftpService.ts`（通过 `spawn(..., { shell: false })` 调用内嵌 Python 3.14t + `paramiko`）驱动，需通过 `obox.permission.SSH_SFTP` 权限校验，并呈现模拟 Windows 资源管理器的对话框（`RemoteFilePickerModal.tsx`），支持地址栏面包屑、前进/后退、上级目录、隐藏文件切换、搜索过滤、排序、新建远程目录以及单选/多选。
- **个性化窗口定制**：扩展可在 `openWindow(options)`、句柄方法（`setOpacity`、`center`、`flashFrame`、`customize`）以及微前端内的 `obox.window.customizeCurrentWindow(patch)` 中定制窗口透明度、背景材质（`mica` / `acrylic` / `tabbed` / `vibrancy`）、圆角半径、主题强调色、置顶层级、防截屏保护、阴影与鼠标穿透（受 `obox.permission.WINDOW_CUSTOMIZE` 权限控制）。

---

## 7. `web.obox` HTTP POST 命令接口安全边界

内置 Web 服务提供的命令执行接口（`GET /api/commands`、`POST /api/commands/execute`、`POST /api/commands/:command`）默认仅绑定环回地址 `127.0.0.1`，并受以下纵深防护约束：
1. **常时比对 Bearer 鉴权**：主进程启动时在内存中生成 192-bit 随机令牌（或读取环境变量 `OBOX_WEB_API_TOKEN`），校验采用 `crypto.timingSafeEqual`，且令牌绝不写入 `localStorage`、不通过 `/api/settings` 修改，也不下发至 Web 门户公开 HTML/SSE。
2. **跨站请求阻断**：携带 `Origin` 头的浏览器请求仅允许与监听 `Host` 严格同源，拒绝跨站页面静默调用本地命令。
3. **输入边界与沙箱透传**：命令 ID 经严格白名单正则校验、参数数量上限 16 个、超时范围限制在 `1000–60000ms`；命中扩展命令时仍遵循原有 `NodeExtensionSandbox`、`PermissionManager` 与 `ExtensionFsGuard` 边界。


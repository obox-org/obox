# obox 国际化 (i18n) 架构设计 — 宿主与扩展双层多语言方案

## 1. 设计目标

1. **宿主与系统扩展实时热切换**：在 `settings`（打包为 `settings.obox`）设置中心或底部状态栏切换语言（`zh-CN` / `en-US` / `ja-JP`）时，整个 obox 桌面外壳、系统扩展与所有已加载用户扩展**零刷新即时生效**。
2. **扩展原生具备独立 i18n 能力**：无论是位于 `<obox安装目录>/extensions/{name}.obox` 的系统扩展还是位于 `~/obox/extensions/{name}.{author}` 的用户扩展，均可通过标准化语言包支持多语言，且不同扩展的词条完全隔离。

---

## 2. 宿主核心 i18n (`src/renderer/src/core/i18n.ts`)

- 语言配置项为 `workbench.locale`（BCP-47 规范：`zh-CN`、`en-US`、`ja-JP`），持久化保存并实时同步至 `<html lang="...">`。
- 翻译函数 `t(key, params)` 支持命名插值与确定性回退链：`currentLocale → en-US → key`。

---

## 3. 核心设计：扩展如何支持 i18n？

obox 为所有扩展（开发目录 `extensions/{name}`，安装目录 `{name}.{author}`）提供**双模式兼容的扩展多语言协议**：

### 模式 A：类 VS Code 的独立 `i18n/<locale>.json` 语言包 + `%key%` NLS 占位符（推荐）

任意扩展目录均可内置 `i18n/` 目录（参见 `extensions/apps/` 与 [base64-inspector](https://github.com/obox-org/base64-inspector)）：

```text
# 开发目录（安装后自动落盘为 ~/obox/extensions/base64-inspector.community/）
extensions/base64-inspector/
├── manifest.json
├── index.html
└── i18n/
    ├── en-US.json      # 默认回退语言包
    ├── zh-CN.json      # 简体中文语言包
    └── ja-JP.json      # 日语语言包
```

1. **Manifest 中使用 `%key%` 占位符**：
   ```json
   {
     "id": "base64-inspector.community",
     "author": "community",
     "name": "%ext.name%",
     "description": "%ext.description%",
     "contributes": {
       "activityBar": [
         {
           "id": "base64-inspector.community.nav",
           "title": "%nav.title%",
           "icon": "FileCode2",
           "actionType": "app",
           "targetId": "app.base64-inspector"
         }
       ]
     }
   }
   ```
2. **加载期自动解析为多语言映射 (`pluginLoader.ts`)**：
   扫描器读取该扩展目录的 `i18n/*.json` 后，将清单中每个 `%key%` 字段自动展开为 `Partial<Record<LocaleCode, string>>` 对象，同时保留完整的 `i18nBundles` 挂载在扩展微前端实例上。用户切换语言时无需重新读取磁盘即可实时切换显示。

### 模式 B：内联多语言对象 `LocalizedText`（适合轻量单文件扩展/主题包）

对于纯主题包（如 [emerald-night-theme](https://github.com/obox-org/emerald-night-theme)，安装至 `~/obox/extensions/emerald-night-theme.community`）或单清单动态扩展，可直接在字段内写多语言映射：

```json
{
  "label": {
    "zh-CN": "翡翠暗夜 (Emerald Night)",
    "en-US": "Emerald Night",
    "ja-JP": "エメラルドナイト"
  }
}
```

### 3.1 命名空间隔离与资源释放

- 每个扩展的 `i18nBundles` 仅归属于自身 `ExtensionManifest` / `AppContribution` 实例，绝不混入宿主全局平铺词典，彻底杜绝不同扩展使用相同 key（如 `ui.clear`）引发的覆盖冲突。
- 扩展被禁用或卸载时，其词典实例随扩展记录一并回收。

---

## 4. 扩展运行时 UI（微前端内部）语言同步

1. **React 扩展组件**：通过 `useWorkbench()` 或 `MicroAppProps.locale` 响应当前语言变化。
2. **HTML 沙箱微前端 (`SandboxMicroApp`)**：宿主在 `iframe` 加载完成与语言切换时，自动向沙箱广播 `obox:i18n` 消息（已预先将 `en-US` 回退词典与当前语言词典合并）：

```ts
{
  type: 'obox:i18n',
  locale: 'zh-CN',
  fallbackLocale: 'en-US',
  messages: {
    'ui.encode': '编码 → Base64',
    'ui.decode': '← 解码 UTF-8',
    'ui.clear': '清空'
  }
}
```

微前端页面监听 `window.addEventListener('message', ...)` 即可实现内部 UI 与宿主语言的无缝同步。

---

## 5. 回退优先级链

```text
精确匹配 (zh-CN) → 语言主码 (zh) → 默认英文 (en-US) → 词典首项 / 原始 key
```

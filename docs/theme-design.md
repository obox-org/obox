# obox 主题系统与设置中心设计 (`extensions/settings`)

## 1. 语义化主题令牌体系

obox 通过 `:root` CSS Custom Properties 统一驱动整个工作台与微前端容器的配色，所有主题均通过 `contributes.themes` 扩展点注册：
- 默认基础主题（`obsidian-slate` 深色 / `paper-studio` 浅色）由系统扩展 `extensions/settings`（打包为 `<obox>/extensions/settings.obox`）注册；
- 可选主题包由 [theme-pack](https://github.com/obox-org/theme-pack) 单独发布；
- 用户主题扩展示例由 [emerald-night-theme](https://github.com/obox-org/emerald-night-theme)（安装至 `~/obox/extensions/emerald-night-theme.community`）注册；
- 用户运行时动态加载的主题同样实时合并进 `registeredThemes` 并可落盘至 `~/obox/extensions/{name}.{author}`。

## 2. Tailwind CSS v4 `.dark` 双模同步

- 在 `src/renderer/src/index.css` 声明 `@custom-variant dark (&:where(.dark, .dark *));`；
- `applyThemeToDocument(theme, fontSize)` 在主题切换时原子化完成三件事：
  1. 同步 `document.documentElement` 的 `.dark` 类名；
  2. 写入全部 `--wb-*` 主题令牌与 `--wb-font-size`；
  3. 通过 `SandboxMicroApp` 向所有运行中的 HTML 微前端广播 `obox:theme` 消息，实现宿主与沙箱子应用的实时主题统一。

## 3. 仿 VS Code 分层设置中心 (`extensions/settings/src/SettingsView.tsx`)

- **独立系统扩展形态**：设置界面本身不写死在主程序外壳中，而是以系统扩展 `extensions/settings`（`author: "obox"`, `locked: true`，打包为 `settings.obox`）独立维护并在底部左侧导航栏注册入口；
- **核心能力**：实时关键词搜索、`用户 / 工作区` 作用域切换、左侧分类树导航（常用设置、外观与主题、国际化 i18n、微前端与窗口、扩展框架）、可视化迷你工作台主题卡片、修改标记与单项/全局重置、以及支持校验与热生效的 `settings.json` 源码编辑模式。

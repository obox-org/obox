# 扩展管理 (Extensions Manager)

**扩展管理**是 `obox` 的核心系统扩展，用于查看系统扩展与用户扩展的运行状态、贡献点、清单配置与 `README.md` 说明，并支持通过本地 `.oix` 扩展包安全安装、升级与卸载用户扩展。

## 安全与持久化特性

- **目录隔离**：所有用户扩展均解压至 `~/obox/extensions/{name}.{author}`，禁止覆写或伪装 `author: "obox"` 的系统扩展。
- **数据保留**：更新或重新安装 `.oix` 时自动保留扩展目录下的 `data/` 与 `storage/` 持久化目录。
- **原生与重启检测**：更新处于运行中的 Rust/Python 原生扩展或声明 `requiresRestart: true` 的扩展时，会提示一键重启以完成切换。
- **内置 README 浏览**：选中任意已安装扩展即可直接阅读其 `README.md` 使用说明。

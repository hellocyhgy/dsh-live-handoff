# Changelog（交接插件，用户可见变化）

## 0.1.0 — 2026-10-30

- 首个版本（**未发布**）：DSH 插件 `dsh-handover` 核心落地——新工作区自动建 4 个交接文档（只建缺的，不覆盖）、首轮回复告知“本次已默认初始化”、常驻落盘协议提示词、每工作区 `.handoff.json` 标记文件。
- 本地测试：`node --test test/` 共 12 个用例全绿。
- 本机用 `install_bundle` 验证过加载（`application: applied`、fiber active），随后 `remove_bundle` 卸下；npm 未发布。

# Changelog（交接插件，用户可见变化）

## 0.2.0 — 2026-12-09（2026-12-13 发布到 npm）

- **包名变更**：`dsh-handover` 于 2026-12-08 被他人占用（npm 上是 ruochen361 的另一个插件），本项目改用 **`dsh-live-handoff`** 发布；代码与行为不变。
- **模板现读**：模板改为每次渲染时从磁盘读（不再跨调用缓存），避免插件热重载后仍渲染旧文案（嵌套模块可能保留旧模板缓存）。
- **实时写**：协议改成“每完成一个里程碑 / 每次拍板立刻写盘”，不再等收工补。
- **口令（可改）**：`1` = 收工（收敛整理）、`2` = 继续；别名保留 `收工` / `今天就到这` / `继续` / `接着做`；整条消息匹配才触发。可用 `.handoff.json` 的 `words` 改。
- **收工语义改为「收敛整理」**：只把累积进展压成 `交接-状态.md` 的「最近 3 条 + 下一步」并回「已保存」，不再承担写文档职责。
- **换对话自动接上**：新对话打开时自动载入 `交接-状态.md` 的有界摘要（≤4 KB，截断会标注），直接按「下一步」接着做。
- **按工作区启停**：`.handoff.json` 的 `enabled: false` 关掉本工作区（不建文件、不注提示词、不响应口令，已建文档不删）；每步重读，**当场生效**，不影响其它工作区。
- **每步自愈**：交接文档被删后，下一步自动补回。
- **修复写盘**：写交接文档时带上该会话的沙箱策略（`ctx.sandboxPolicy.resolve({ session })`）。此前不传策略，`dsh-fs-sandbox` 会用部署默认根目录做 contain 校验，连 agent 自己的工作区都判成 `file access denied under workspace-write mode`，导致空目录里文档没生成。
- 标记文件升级到 schema v2（`enabled` / `words` / `files`），旧标记自动升级。
- **上架物料**：`README.md`（英文）、`README.zh.md`、`LICENSE`（MIT）；`package.json` 补 `repository` / `homepage` / `bugs`。`npm pack` 共 19 个文件。
- 测试：12 → **19 个用例全绿**。

## 0.1.0 — 2026-10-30

- 首个版本（**未发布**）：DSH 插件 `dsh-live-handoff` 核心落地——新工作区自动建 4 个交接文档（只建缺的，不覆盖）、首轮回复告知“本次已默认初始化”、常驻落盘协议提示词、每工作区 `.handoff.json` 标记文件。
- 本地测试：`node --test test/` 共 12 个用例全绿。
- 本机用 `install_bundle` 验证过加载（`application: applied`、fiber active），随后 `remove_bundle` 卸下；npm 未发布。

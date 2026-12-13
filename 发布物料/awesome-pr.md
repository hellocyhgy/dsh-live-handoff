# 上架 awesome-dsh-plugin · 投稿物料（2026-12-13 备好，等 GitHub 可达时提交）

## 1. 新建文件

仓库 fork 后，新建文件：`data/plugins/hellocyhgy__dsh-live-handoff.yml`

```yaml
url: "https://github.com/hellocyhgy/dsh-live-handoff"
name: "hellocyhgy/dsh-live-handoff"
category: session
description:
  en: "Creates per-workspace handoff docs (status, plan, changelog, progress) on a workspace's first session, writes progress into them as you chat, reloads a bounded summary in a new conversation, and collapses the accumulated work into recent-3-plus-next-steps when you type 收工."
  zh: 新工作区第一次开会话自动建好交接文档（交接-状态/计划/CHANGELOG/进度），聊天过程中实时写入进展，换对话自动载入有界摘要接着做，打「收工」把累积进展收敛成「最近 3 条 + 下一步」。
```

## 2. PR 标题

`Add hellocyhgy/dsh-live-handoff`

## 3. PR 正文

```markdown
## What

Adds **hellocyhgy/dsh-live-handoff** to the curated list, under `session`.

- npm: https://www.npmjs.com/package/dsh-live-handoff (v0.2.0)
- repo: https://github.com/hellocyhgy/dsh-live-handoff
- install: `dsh plugin add dsh-live-handoff`

## Why session

Picking up work in a new conversation is a cross-session-continuity problem: the plugin keeps per-workspace handoff documents (`交接-状态.md` / `计划.md` / `CHANGELOG.md` / `进度.md`) and carries a bounded summary into the next conversation.

## Does this meet the bar?

- dsh.bundle manifest ✓
- 1-day-old repo rule: repo created 2026-12-09 ✓
- description is single-line and factual ✓
- PR adds exactly one entry ✓
- follow-up: `dsh-plugin` topic to be added on the repo
```

## 4. 步骤

1. fork：https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/fork
2. Add file → Create new file → 路径 `data/plugins/hellocyhgy__dsh-live-handoff.yml` → 粘贴上面 YAML
3. Commit changes → 选 "Create a new branch for this commit and start a pull request" → 建 PR（标题用上面的）
4. 到 https://github.com/hellocyhgy/dsh-live-handoff → About 齿轮 → Topics 加 `dsh-plugin`

## 5. 备注

- 仓库名/目录名固定为 `dsh-live-handoff`（原名 `dsh-handover` 在 npm 被占，已更名）。
- 官方 GitHub 在此网络不可达（ERR_CONNECTION_TIMED_OUT，443 被墙、SSH 22 通），提交流程需代理/VPN 或换网络。
- 发真版时（bump 0.2.1 → `git tag v0.2.1 && git push origin v0.2.1`）会触发已配置的 Trusted Publisher（id 3d1a0371-ca38-42d3-8d75-58450457db12）自动发布，记得提醒用户。

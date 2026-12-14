# dsh-live-handoff（交接文档）

<img src="assets/promo.png" width="420" alt="dsh-live-handoff：工作区自己为下一个对话写好的交接文档" />

让工作区自己为下一个对话写下交接文档。

DeepSeek Harness 里一个工作区对应一份共享状态，但工作区里的**对话**是来来去去的。这个插件把工作区状态变成可持久的东西：新工作区第一个会话自动建好一套交接文档，之后随工作实时更新——下一个对话不用翻聊天记录就能接着干。

- **自动初始化**：新工作区第一个会话自动建好 `交接-状态.md`（状态）、`计划.md`（计划）、`CHANGELOG.md`、`进度.md`（进度）。只建缺的，已有内容绝不覆盖。
- **首轮告知**：第一次回复会说明「本次已默认初始化交接文档」以及两个口令怎么用。
- **实时写**：要求 agent 在完成里程碑、拍板结论时当场写进文档，不要攒到最后。
- **换对话自动接上**：同一工作区新开对话时，自动注入一份 `交接-状态.md` 的有界摘要（≤4 KB，截断会标注），直接从「下一步」接着做。
- **两个口令**：说「收工」（或「收工吧」「先这样」「下班了」）把累积进展压成「最近 3 条 + 下一步」，有 git 仓库就顺手提交推送；说「继续」（或「接着做」）重读摘要接着干。别名都能在 `.handoff.json` 的 `words` 里改。
- **按工作区开关**：在 `.handoff.json` 写 `"enabled": false`，本工作区就完全静默，不影响其它工作区；下一步当场生效，不用重启。不需要 `进度.md` 的工作区可再写 `"createProgress": false`。
- **设计上不打扰**：写文件出错不会影响会话创建；子代理只建文件、不做首轮告知。

## 安装

```bash
npm install -D dsh-live-handoff
```

或通过 DSH 插件管理器安装本地路径 / tarball。包内自带 Cordis bundle 补丁（`cordis.patch.yml`），装上即可生效，无需改配置文件。

需要与 `package.json` 里 `engines.dsh` 匹配的 DSH 版本。

## 配置

插件配置（可选，括号内为默认值）：

```yaml
id: handover
name: '@deepseek-ai/dsh-live-handoff'
config:
  autoInit: true        # 新工作区自动建缺的文档
  announce: true        # 首轮告知
  createProgress: true  # 是否连 进度.md 一起建
  force: false          # 盘根 / home 也初始化
  files:
    status: 交接-状态.md
    plan: 计划.md
    changelog: CHANGELOG.md
    progress: 进度.md
```

工作区级设置放在根目录 `.handoff.json`（插件会自动创建；之后编辑它优先于插件配置）：

```json
{
  "enabled": true,
  "words": {
    "wrapUp": ["收工", "收工吧", "先这样", "下班了"],
    "resume": ["继续", "继续吧", "接着做"]
  }
}
```

## 行为一览

| 场景 | 行为 |
| --- | --- |
| 新工作区第一次会话 | 建好缺的文档，首轮回复告知 |
| 已有文档 | 不覆盖、不重复告知；改为注入有界摘要 |
| 发 `收工` / `收工吧` / `先这样` | 刷新状态文档的「最近 3 条 + 下一步」，git 仓库里顺手提交推送，回「已保存」 |
| 发 `继续` / `接着做` | 重读状态摘要，按「下一步」继续 |
| `enabled: false` | 仅本工作区：不建文件、不注提示词、不响应口令 |
| 中途删了文档 | 下一轮自动补回 |
| 子代理 | 建文件，但首轮不告知 |

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `交接-状态.md` | 当前版本、最近 3 条、下一步、决策、环境 |
| `计划.md` | 长期目标、路线图、待决事项 |
| `CHANGELOG.md` | 用户可见变化 |
| `进度.md` | 一行一条里程碑 |

## 开发

```bash
node --test test/*.test.mjs   # 19 个用例
node scripts/check-handoff.mjs
```

## 许可证

MIT

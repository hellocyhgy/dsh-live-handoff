# dsh-live-handoff

<img src="assets/promo.png" width="420" alt="dsh-live-handoff: handover documents a workspace writes for its own next conversation" />

Handover documents that a workspace writes for its own next conversation.

DeepSeek Harness workspaces share one context per workspace, but the *conversations* inside a workspace come and go. This plugin makes the workspace state durable: it creates a small handover set on the first session in a new workspace and keeps it current as work happens, so a later conversation can pick up without re-reading a chat log.

- **Auto-create** — the first session in a workspace gets `交接-状态.md` (status), `计划.md` (plan), `CHANGELOG.md`, and `进度.md` (progress log). Only missing files are created; existing content is never overwritten.
- **Announce once** — the first reply says the handover docs were created and what the two commands do.
- **Live writing** — the agent is told to write milestones and decisions down as they happen, not to save them up for the end.
- **Resume** — a new conversation in the same workspace automatically receives a bounded summary of the status doc (≤4 KB, marker when truncated) and continues from "Next steps".
- **Two commands** — say `收工` (also 收工吧 / 先这样 / 下班了) to wrap up (compress progress into "Recent 3 + Next steps", then commit and push if the workspace is a git repo) or `继续` (also 接着做) to resume. Words and their aliases can be changed in `.handoff.json`.
- **Per-workspace switch** — set `"enabled": false` in `.handoff.json` to make the plugin silent in one workspace without touching any other; it takes effect on the next turn, no restart needed.
- **Optional check tool** — `handoff_check` (0.4.0+) audits the handover set: files present, required sections, "Recent 3" overflow, missing dates, broken `.md` references, summary truncation, version drift. Read-only — it never writes; each finding carries a fix hint. Hosts without the tools service simply don't get the tool.
- **Silent by design** — file errors never break session creation; subagents get the files but not the announcement.

## Install

```bash
npm install -D dsh-live-handoff
```

or install the local path / tarball through the DSH plugin manager. The package ships a Cordis bundle patch (`cordis.patch.yml`), so installing it is enough — no configuration file needed.

Requires a DSH release matching `engines.dsh` in `package.json`.

## Configuration

Plugin config (optional, defaults shown):

```yaml
id: handover
name: '@deepseek-ai/dsh-live-handoff'
config:
  autoInit: true        # create missing docs in new workspaces
  announce: true        # announce on the first reply
  createProgress: true  # also create 进度.md
  force: false          # initialize even in home/drive root
  files:
    status: 交接-状态.md
    plan: 计划.md
    changelog: CHANGELOG.md
    progress: 进度.md
```

Workspace settings live in `.handoff.json` at the workspace root (created automatically; later edits win over plugin config):

```json
{
  "enabled": true,
  "createProgress": false,
  "words": {
    "wrapUp": ["收工", "收工吧", "先这样", "下班了"],
    "resume": ["继续", "继续吧", "接着做"]
  }
}
```

## How it behaves

| Situation | What happens |
| --- | --- |
| New workspace, first session | Files that don't exist yet are created; first reply announces it. |
| Existing docs | Nothing is overwritten or announced again; a bounded summary is injected instead. |
| `收工` / `收工吧` / `先这样` / `下班了` | Status doc's "Recent 3 + Next steps" is refreshed, the change is committed (and pushed) when in a git repo; replies "已保存". |
| `继续` / `继续吧` / `接着做` | Status summary is re-read and work continues from "Next steps". |
| `enabled: false` / `createProgress: false` | No files, no prompt section, no commands in this workspace only; the latter also skips `进度.md`. |
| File deleted mid-session | Re-created on the next turn. |
| Agent calls `handoff_check` | Read-only audit of the handover set; returns PASS / WARN / FAIL with a fix hint per finding. Nothing is written. |
| Subagent | Files are created; no first-reply announcement. |

## Files

| File | Purpose |
| --- | --- |
| `交接-状态.md` | Current version, recent 3, next steps, decisions, environment |
| `计划.md` | Long-term goals, roadmap, open decisions |
| `CHANGELOG.md` | User-visible changes |
| `进度.md` | One line per milestone |

## Development

```bash
node --test test/*.test.mjs   # 38 tests
node scripts/check-handoff.mjs
```

## License

MIT

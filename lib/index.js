/**
 * dsh-live-handoff：默认初始化交接文档 + 实时落盘协议 + 口令（收工 / 继续）。
 *
 * 三个挂载点：
 * 1. `agent/created`（serial、被 await）—— 建缺的文件、写标记、挂提示词段；
 *    整体 try/catch，任何异常都不能让会话创建失败。
 * 2. `session/event` 的 `turn/start` —— 每步重读 `.handoff.json`，让「关掉 / 打开 / 改口令」
 *    当场生效（文档被删了也会补回来）。
 * 3. `session/event` 的 `turn/end` —— 首轮结束后把「首轮告知」降级为常驻协议段。
 * 4. `ctx.tools.register` —— 可选：只读体检工具 `handoff_check`（宿主没有 tools 服务就跳过，
 *    不影响前三个挂载点；插件在 DSH 上加载时 tools 服务总是先就绪）。
 *
 * 零依赖：只用 Node 内置模块与 ctx 上的宿主服务。
 */

import { readFileSync } from 'node:fs'
import { managedFiles, resolveConfig } from './config.js'
import { dangerousDirectory, ensureDocs, today } from './init.js'
import { freshInitText, protocolText, resumeText } from './prompt.js'
import { loadSettings, needsMarkerWrite, settingsKey, writeMarker } from './settings.js'
import { readStatusSummary } from './summary.js'
import { TOOL_NAME, createCheckTool } from './tool.js'

export const name = 'dsh-live-handoff'

const SECTION_ORDER = 900

function packageVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  const version = packageVersion()

  /** agentId -> { agent, cwd, fresh, installed, dispose, key, words } */
  const state = new Map()

  /**
   * 只在宿主有 tools 服务时注册 `handoff_check`；注册一次就够。
   * 放在 apply 里先试一次、`agent/created` 里再兜一次：服务晚到也能注册上。
   */
  let toolReady = false
  const registerTool = () => {
    if (toolReady) return
    try {
      const tools = typeof ctx.get === 'function' ? ctx.get('tools') : undefined
      if (!tools || typeof tools.register !== 'function') return
      toolReady = true
      ctx.effect(() => tools.register(createCheckTool({ ctx, config, version })))
    } catch (error) {
      toolReady = false
      try {
        ctx.logger?.warn?.(`dsh-live-handoff: ${TOOL_NAME} 注册失败，已跳过`, error)
      } catch {
        // 日志失败也不能影响插件其它部分
      }
    }
  }
  registerTool()

  const installSection = (agent, listenerCtx, sectionName, text) => {
    const scope = agent?.ctx ?? listenerCtx
    if (!scope || typeof scope.effect !== 'function' || typeof scope.systemPrompt?.section !== 'function') return undefined
    try {
      return scope.effect(() => scope.systemPrompt.section({ name: sectionName, order: SECTION_ORDER, text }))
    } catch {
      return undefined
    }
  }

  const installInto = (entry, sectionName, text) => {
    const dispose = installSection(entry.agent, undefined, sectionName, text)
    if (dispose === undefined) return false
    entry.dispose = dispose
    entry.installed = true
    return true
  }

  const disposeEntry = (entry) => {
    if (!entry?.installed) return
    try {
      entry.dispose?.()
    } catch {
      // 拆除失败不影响后续：宿主会随 agent 销毁回收作用域
    }
    entry.dispose = undefined
    entry.installed = false
    entry.fresh = false
  }

  /** 补建缺的文档 + 按需写/升级标记文件。 */
  const prepareDocs = async ({ cwd, fs, settings, date, policy }) => {
    const files = managedFiles({
      ...config,
      createProgress: config.createProgress !== false && settings.createProgress !== false,
    })
    const result = await ensureDocs({ cwd, fs, files, version, date, policy })
    if (needsMarkerWrite({ stored: settings.stored, created: result.created })) {
      await writeMarker({
        cwd,
        fs,
        marker: config.marker,
        version,
        date,
        created: result.created,
        stored: settings.stored,
        settings,
        policy,
      })
    }
    return { files, created: result.created }
  }

  /**
   * 该 agent / 会话的沙箱策略。ctx.fs 的写盘由 dsh-fs-sandbox 校验：
   * 不带 policy 时用的是部署默认的 workspaceRoot（不是 agent 的工作目录），
   * 在别的目录里写会被判成「file access denied under workspace-write mode」。
   */
  const policyFor = (agentOrSession) => {
    try {
      const sandboxPolicy = ctx.get?.('sandboxPolicy')
      if (!sandboxPolicy || typeof sandboxPolicy.resolve !== 'function') return undefined
      // Agent 有 .session；Session 自身有 .header。两种都接。
      const session = agentOrSession?.session ?? (agentOrSession?.header ? agentOrSession : undefined)
      return sandboxPolicy.resolve(session ? { session } : {})
    } catch {
      return undefined
    }
  }

  // 插件卸载时把还挂着的注册项一起拆掉
  ctx.effect(() => () => {
    for (const entry of state.values()) disposeEntry(entry)
    state.clear()
  })

  ctx.on('agent/created', async function (payload) {
    try {
      registerTool()
      if (!config.autoInit) return
      const agent = payload?.agent
      const agentId = agent?.id
      if (!agentId) return
      const fs = ctx.get('fs')
      const workingDirectory = ctx.get('workingDirectory')
      if (!fs || !workingDirectory) return
      const cwd = await workingDirectory.ensure(agent, payload?.signal)
      if (!cwd) return
      if (!config.force && dangerousDirectory(cwd)) return

      const settings = await loadSettings({ cwd, fs, marker: config.marker, config })
      const entry = {
        agent,
        cwd,
        fresh: false,
        installed: false,
        dispose: undefined,
        key: settingsKey(settings),
        words: settings.words,
        createProgress: settings.createProgress,
      }
      state.set(agentId, entry)
      // 本工作区被关掉：不建文件、不挂提示词；条目留着，下一步里打开开关能当场复活
      if (!settings.enabled) return

      const policy = policyFor(agent)
      const { files, created } = await prepareDocs({ cwd, fs, settings, date: today(), policy })

      let section = 'dsh-live-handoff/protocol'
      let text
      let fresh = false
      if (config.announce && isRootAgent(ctx, agent)) {
        if (created.length > 0) {
          fresh = true
          section = 'dsh-live-handoff/fresh-init'
          text = freshInitText({ cwd, created, files, words: settings.words })
        } else {
          const summary = await readStatusSummary({ cwd, fs, name: files.status })
          if (summary) {
            section = 'dsh-live-handoff/resume'
            text = resumeText({ cwd, files, summary, words: settings.words })
          }
        }
      }
      text ??= protocolText({ cwd, files, words: settings.words })
      if (installInto(entry, section, text)) entry.fresh = fresh
    } catch (error) {
      try {
        ctx.logger?.warn?.('dsh-live-handoff: 初始化失败，已跳过', error)
      } catch {
        // 日志也不允许影响会话
      }
    }
  })

  ctx.on('session/event', async function (session, event) {
    if (event?.type !== 'turn/start') return
    const agentId = session?.id
    const entry = state.get(agentId)
    if (!entry) return
    try {
      const fs = ctx.get('fs')
      if (!fs) return
      const settings = await loadSettings({ cwd: entry.cwd, fs, marker: config.marker, config })
      const key = settingsKey(settings)
      entry.createProgress = settings.createProgress

      if (!settings.enabled) {
        disposeEntry(entry)
        entry.key = key
        return
      }

      // 每一步都补一次缺的文档（只有 stat / 必要的写，开销很小）
      const { files } = await prepareDocs({
        cwd: entry.cwd,
        fs,
        settings,
        date: today(),
        policy: policyFor(session) ?? policyFor(entry.agent),
      })

      if (!entry.installed) {
        // 刚被打开：挂协议
        if (installInto(entry, 'dsh-live-handoff/protocol', protocolText({ cwd: entry.cwd, files, words: settings.words }))) {
          entry.key = key
          entry.words = settings.words
        }
        return
      }

      if (key !== entry.key) {
        // 口令被改：换成新口令的协议段
        disposeEntry(entry)
        if (installInto(entry, 'dsh-live-handoff/protocol', protocolText({ cwd: entry.cwd, files, words: settings.words }))) {
          entry.key = key
          entry.words = settings.words
        }
      }
    } catch {
      // 设置读不了就当没变化
    }
  })

  // 首轮结束：把「首轮告知」降级为常驻协议，只出现一次是确定性的，不靠模型自律
  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/end') return
    const entry = state.get(session?.id)
    if (!entry?.installed || !entry.fresh) return
    disposeEntry(entry)
    const files = managedFiles({
      ...config,
      createProgress: config.createProgress !== false && entry.createProgress !== false,
    })
    installInto(entry, 'dsh-live-handoff/protocol', protocolText({ cwd: entry.cwd, files, words: entry.words }))
  })

  ctx.on('agent/disposed', (payload) => {
    const agentId = payload?.agent?.id
    const entry = state.get(agentId)
    if (entry) disposeEntry(entry)
    state.delete(agentId)
  })
}

/** 只对根 agent 做首轮告知 / 自动接上；子代理（subagent）只享受文件初始化。 */
function isRootAgent(ctx, agent) {
  try {
    // DSH 0.3.x 起 AgentRegistry 不再暴露 roots()：代理深度改由会话头 /
    // 创建选项给出（0 = 根代理，>0 = 子代理）。两处任意一个可读就以它为准。
    const depths = [agent?.session?.header?.delegationDepth, agent?.options?.subagentDepth]
      .filter((value) => typeof value === 'number' && Number.isFinite(value))
    if (depths.length > 0) return Math.max(...depths) <= 0
    // 兼容旧版宿主：仍有 roots() 时照旧按根列表判断。
    const agents = ctx.get?.('agents')
    const roots = agents?.roots?.()
    if (!Array.isArray(roots) || roots.length === 0) return true
    return roots.some((candidate) => candidate === agent || candidate?.id === agent.id)
  } catch {
    return true
  }
}

/**
 * dsh-handover：默认初始化交接文档 + 随聊落盘协议。
 *
 * 两个挂载点：
 * 1. `agent/created`（serial、被 await）—— 只建缺的文件，并给这个 agent 挂一段提示词；
 *    整体 try/catch，任何异常都不能让会话创建失败。
 * 2. `session/event` 的 `turn/end` —— 首轮结束后把「首轮告知」段降级为常驻协议段。
 *
 * 零依赖：只用 Node 内置模块与 ctx 上的宿主服务。
 */

import { readFileSync } from 'node:fs'
import { managedFiles, resolveConfig } from './config.js'
import { dangerousDirectory, ensureDocs, today, writeMarker } from './init.js'
import { freshInitText, protocolText } from './prompt.js'

export const name = 'dsh-handover'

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
  const files = managedFiles(config)
  const version = packageVersion()
  const sections = new Map()

  const clear = (agentId) => {
    const entry = sections.get(agentId)
    if (!entry) return
    sections.delete(agentId)
    try {
      entry.dispose?.()
    } catch {
      // 拆除失败不影响后续，宿主会随 agent 销毁一起回收作用域
    }
  }

  const install = (agent, listenerCtx, sectionName, text) => {
    const scope = agent?.ctx ?? listenerCtx
    if (!scope || typeof scope.effect !== 'function' || typeof scope.systemPrompt?.section !== 'function') return undefined
    try {
      return scope.effect(() => scope.systemPrompt.section({ name: sectionName, order: SECTION_ORDER, text }))
    } catch {
      return undefined
    }
  }

  // 插件卸载时把还挂着的注册项一起拆掉
  ctx.effect(() => () => {
    for (const agentId of [...sections.keys()]) clear(agentId)
  })

  ctx.on('agent/created', async function (payload) {
    try {
      if (!config.autoInit) return
      const agent = payload?.agent
      const agentId = agent?.id
      if (!agentId) return
      const workingDirectory = ctx.get('workingDirectory')
      const fs = ctx.get('fs')
      if (!workingDirectory || !fs) return
      const cwd = await workingDirectory.ensure(agent, payload?.signal)
      if (!cwd) return
      if (!config.force && dangerousDirectory(cwd)) return

      const date = today()
      const result = await ensureDocs({ cwd, fs, files, version, date })
      if (result.created.length > 0) {
        await writeMarker({ cwd, fs, marker: config.marker, version, created: result.created, date })
      }

      const fresh = config.announce && result.created.length > 0 && isRootAgent(ctx, agent)
      const text = fresh
        ? freshInitText({ cwd, created: result.created, files })
        : protocolText({ cwd, files })
      const dispose = install(agent, this, fresh ? 'dsh-handover/fresh-init' : 'dsh-handover/protocol', text)
      if (dispose) sections.set(agentId, { dispose, agent, fresh, cwd })
    } catch (error) {
      try {
        ctx.logger?.warn?.('dsh-handover: 初始化失败，已跳过', error)
      } catch {
        // 日志也不允许影响会话
      }
    }
  })

  // 首轮结束：把「首轮告知」降级为常驻协议，只出现一次是确定性的，不靠模型自律
  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/end') return
    const entry = sections.get(session?.id)
    if (!entry?.fresh) return
    clear(session.id)
    const dispose = install(entry.agent, undefined, 'dsh-handover/protocol', protocolText({ cwd: entry.cwd, files }))
    if (dispose) sections.set(session.id, { dispose, agent: entry.agent, fresh: false, cwd: entry.cwd })
  })

  ctx.on('agent/disposed', (payload) => clear(payload?.agent?.id))
}

/** 只对根 agent 做首轮告知；子代理（subagent）只享受文件初始化。 */
function isRootAgent(ctx, agent) {
  try {
    const agents = ctx.get?.('agents')
    const roots = agents?.roots?.()
    if (!Array.isArray(roots) || roots.length === 0) return true
    return roots.some((candidate) => candidate === agent || candidate?.id === agent.id)
  } catch {
    return true
  }
}

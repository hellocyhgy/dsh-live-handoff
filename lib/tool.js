/**
 * `handoff_check` 工具：把 `check.js` 的纯逻辑接到宿主上。
 *
 * 只读：全程只 stat / readText，不写任何文件；写盘仍交给模型按协议做。
 * 宿主没有 tools 服务时整个模块不会被用到（index.js 里注册前会先探一下）。
 */

import { join } from 'node:path'
import { checkHandoff, referencedFiles } from './check.js'
import { managedFiles, mergeWords } from './config.js'

export const TOOL_NAME = 'handoff_check'

export const TOOL_DESCRIPTION = [
  '只读体检本工作区的交接文档：`.handoff.json` 是否有效、四个文档齐不齐、状态文档的必备小节在不在、',
  '「最近完成」是否超过 3 条、「下一步」有没有编号条目、摘要会不会被截断、正文引用的 .md 是否存在、',
  '版本号是否与 package.json 一致。',
  '返回 verdict（PASS / WARN / FAIL）、条数统计、每个文档是否在位，以及逐条修法。',
  '不改任何文件。用户问「交接文档干净吗 / 体检一下 / 交接文档有没有问题」时调用。',
].join('')

function messageOf(error) {
  if (error === null || error === undefined) return '未知错误'
  if (typeof error === 'string') return error
  if (typeof error.message === 'string') return error.message
  return String(error)
}

function textRender(_args, value) {
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }]
}

async function statSafely(fs, abs) {
  try {
    return await fs.stat(await fs.resolve(abs))
  } catch {
    return undefined
  }
}

async function readSafely(fs, abs) {
  try {
    const target = await fs.resolve(abs)
    if ((await fs.stat(target)) === undefined) return undefined
    return await fs.readText(target)
  } catch {
    return undefined
  }
}

async function workspaceOf(ctx, exec) {
  try {
    const workingDirectory = ctx.get?.('workingDirectory')
    if (workingDirectory && typeof workingDirectory.ensure === 'function') {
      const cwd = await workingDirectory.ensure(exec?.agent)
      if (typeof cwd === 'string' && cwd !== '') return cwd
    }
  } catch {
    // 拿不到就退回进程目录：体检本身不写盘，退错目录也只是结果不准
  }
  return process.cwd()
}

/** 收集快照并跑 checkHandoff。 */
async function inspect({ ctx, config, exec }) {
  const fs = ctx.get?.('fs')
  if (!fs) throw new Error('这个环境没有可用的文件服务（ctx.fs），没法体检')

  const cwd = await workspaceOf(ctx, exec)

  // 1. 标记文件：能解析就用，解析失败把原文带上（不要静默当成“没初始化”）
  let marker
  let markerError
  const markerText = await readSafely(fs, join(cwd, config.marker))
  if (markerText !== undefined) {
    try {
      const parsed = JSON.parse(markerText)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) marker = parsed
      else markerError = '内容不是 JSON 对象'
    } catch (error) {
      markerError = messageOf(error)
    }
  }

  // 2. 文件快照
  const files = managedFiles({
    ...config,
    createProgress: config.createProgress !== false && marker?.createProgress !== false,
  })
  const present = {}
  for (const name of Object.values(files)) {
    present[name] = (await statSafely(fs, join(cwd, name))) !== undefined
  }

  // 3. 状态文档正文 + 它引用的文件
  const statusText = present[files.status] === true ? ((await readSafely(fs, join(cwd, files.status))) ?? '') : ''
  const refs = []
  for (const name of referencedFiles(statusText)) {
    if (name === files.status) continue
    refs.push({ name, exists: (await statSafely(fs, join(cwd, name))) !== undefined })
  }

  // 4. 版本号（工作区自带 package.json 才比对）
  let packageVersion
  const packageText = await readSafely(fs, join(cwd, 'package.json'))
  if (packageText !== undefined) {
    try {
      const parsed = JSON.parse(packageText)
      if (parsed && typeof parsed.version === 'string') packageVersion = parsed.version
    } catch {
      // package.json 坏了不是交接文档的问题，跳过版本比对
    }
  }

  const words = mergeWords(mergeWords(config.words, undefined), marker?.words)
  return { cwd, marker, markerError, files, present, statusText, refs, packageVersion, words }
}

/**
 * @param {{ ctx: object, config: object, version?: string }} options
 * @returns 工具规格（交给宿主 `register`）
 */
export function createCheckTool({ ctx, config, version }) {
  return {
    name: TOOL_NAME,
    description: TOOL_DESCRIPTION,
    parameters: {},
    output: { schema: { type: 'string' }, render: textRender },
    async execute(_args, exec) {
      try {
        const snapshot = await inspect({ ctx, config, exec })
        const result = checkHandoff({
          marker: snapshot.marker,
          markerError: snapshot.markerError,
          files: snapshot.files,
          present: snapshot.present,
          statusText: snapshot.statusText,
          refs: snapshot.refs,
          packageVersion: snapshot.packageVersion,
          words: snapshot.words,
        })
        return JSON.stringify({
          ok: result.verdict !== 'FAIL',
          workspaceRoot: snapshot.cwd,
          enabled: snapshot.marker?.enabled !== false,
          pluginVersion: version,
          ...result,
        })
      } catch (error) {
        throw new Error('handoff: ' + messageOf(error))
      }
    },
  }
}

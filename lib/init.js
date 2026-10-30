/**
 * 初始化逻辑：只用注入进来的 fs 适配器（ctx.fs），不弹网络、不跑子进程。
 * 所有失败都是“跳过这个文件”，不影响其余文件，也绝不抛到事件外层。
 */

import { basename, join, parse, resolve } from 'node:path'
import { homedir } from 'node:os'
import { renderTemplate } from './template.js'

/** 盘根与用户 home 默认不初始化，避免在意外目录里撒文件。 */
export function dangerousDirectory(cwd) {
  const abs = resolve(String(cwd ?? ''))
  if (!abs) return 'invalid'
  const { root } = parse(abs)
  const trim = (value) => value.replace(/[\\/]+$/, '')
  if (root && trim(abs).toLowerCase() === trim(root).toLowerCase()) return 'root'
  try {
    const home = homedir()
    if (home && trim(abs).toLowerCase() === trim(resolve(home)).toLowerCase()) return 'home'
  } catch {
    // homedir() 取不到时只看盘根
  }
  return undefined
}

/** 本地日期（YYYY-MM-DD），用作模板变量。 */
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function errorText(error) {
  return String(error?.message ?? error ?? 'unknown')
}

/**
 * 保证 files 里的每个文件存在；已存在的一律不动。
 * @returns {{ created: string[], skipped: string[], errors: {name: string, message: string}[] }}
 */
export async function ensureDocs({ cwd, fs, files, version, date }) {
  const created = []
  const skipped = []
  const errors = []
  const cwdName = basename(resolve(cwd))
  for (const [kind, name] of Object.entries(files)) {
    try {
      const target = await fs.resolve(join(cwd, name))
      const info = await fs.stat(target)
      if (info !== undefined && info !== null) {
        skipped.push(name)
        continue
      }
      const content = renderTemplate(kind, { date, cwdName, version })
      await fs.writeText(target, content)
      created.push(name)
    } catch (error) {
      errors.push({ name, message: errorText(error) })
    }
  }
  return { created, skipped, errors }
}

/** 写（或刷新）标记文件，记录这是插件建的文档；写入失败也不影响主流程。 */
export async function writeMarker({ cwd, fs, marker, version, created, date }) {
  try {
    const payload = {
      schemaVersion: 1,
      plugin: 'dsh-handover',
      version,
      createdAt: date,
      files: created,
    }
    const target = await fs.resolve(join(cwd, marker))
    await fs.writeText(target, JSON.stringify(payload, null, 2) + '\n')
    return true
  } catch {
    return false
  }
}

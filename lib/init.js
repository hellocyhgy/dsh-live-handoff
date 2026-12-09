/**
 * 初始化逻辑：只用注入进来的 fs 适配器（ctx.fs），不弹网络、不跑子进程。
 * 所有失败都是“跳过这个文件”，不影响其余文件，也绝不抛到事件外层。
 */

import { readFileSync } from 'node:fs'
import { basename, join, parse, resolve } from 'node:path'
import { homedir } from 'node:os'

// 模板在每次渲染时现读，不跨调用缓存：插件热重载后旧模块实例仍可能持有
// `template.js` 的内存缓存（Node 按 URL 去重，嵌套 import 不随热重载刷新），
// 导致升级后仍渲染旧文案。这里本地直读可以绕开那层缓存。
function renderTemplate(kind, vars = {}) {
  const text = readFileSync(new URL(`../templates/${kind}.md`, import.meta.url), 'utf8')
  const date = vars.date ?? ''
  const cwdName = vars.cwdName ?? ''
  const version = vars.version ?? ''
  return text
    .replaceAll('{date}', date)
    .replaceAll('{cwdName}', cwdName)
    .replaceAll('{version}', version)
}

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
 * @param policy - 该 agent 会话的沙箱策略（ctx.sandboxPolicy.resolve({ session })）：
 *   不传时 ctx.fs 会退回部署默认根目录，工作区外的目录一律写不进。
 * @returns {{ created: string[], skipped: string[], errors: {name: string, message: string}[] }}
 */
export async function ensureDocs({ cwd, fs, files, version, date, policy }) {
  const created = []
  const skipped = []
  const errors = []
  const cwdName = basename(resolve(cwd))
  for (const [kind, name] of Object.entries(files)) {
    try {
      const target = await fs.resolve(join(cwd, name))
      let info
      let statError
      try {
        info = await fs.stat(target)
      } catch (error) {
        statError = errorText(error)
      }
      if (statError !== undefined) {
        // stat 本身失败（权限 / 路径问题）：算这次写失败，但不影响其它文件
        errors.push({ name, message: statError })
        continue
      }
      if (info !== undefined && info !== null) {
        skipped.push(name)
        continue
      }
      const content = renderTemplate(kind, { date, cwdName, version })
      await fs.writeText(target, content, undefined, undefined, policy)
      created.push(name)
    } catch (error) {
      errors.push({ name, message: errorText(error) })
    }
  }
  return { created, skipped, errors }
}

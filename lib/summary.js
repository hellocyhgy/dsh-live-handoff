/**
 * 从 `交接-状态.md` 抽出有界摘要，供新对话自动接上。
 * 只认几个固定小节；文件是用户手写的、格式可能不标准，所以全部按“抽不到就退回原文前缀”处理。
 */

import { join } from 'node:path'

/** 摘要里保留的小节（按标题包含匹配）。 */
const KEEP = ['项目定义', '当前版本', '最近完成', '下一步']

export const DEFAULT_SUMMARY_LIMIT = 4000

export function splitSections(text) {
  const sections = []
  let current = { level: 1, title: '', body: [] }
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (heading) {
      if (current.title || current.body.length > 0) sections.push(current)
      current = { level: heading[1].length, title: heading[2], body: [] }
      continue
    }
    current.body.push(line)
  }
  if (current.title || current.body.length > 0) sections.push(current)
  return sections
}

function bound(text, limit) {
  if (!text) return ''
  if (text.length <= limit) return text
  const suffix = '\n\n…（摘要已截断，完整内容见 交接-状态.md）'
  const room = Math.max(64, limit - suffix.length)
  let cut = text.lastIndexOf('\n', room)
  if (cut < room * 0.6) cut = room
  return text.slice(0, cut).trimEnd() + suffix
}

/** 纯函数：从状态文档文本生成摘要。 */
export function statusSummary(text, limit = DEFAULT_SUMMARY_LIMIT) {
  const source = String(text ?? '')
  if (!source.trim()) return ''
  const sections = splitSections(source)
  const picked = sections.filter((section) => KEEP.some((key) => section.title.includes(key)))
  const render = (section) => `${'#'.repeat(section.level)} ${section.title}\n${section.body.join('\n').trim()}`
  if (picked.length === 0) return bound(source.trim(), limit)

  // 「下一步」是新对话真正要接的东西：先给它保底预算，剩下的再给其它小节。
  const next = picked.filter((section) => section.title.includes('下一步'))
  const others = picked.filter((section) => !next.includes(section))
  const nextBody = next.map(render).join('\n\n').trim()
  const othersBody = others.map(render).join('\n\n').trim()
  if (!nextBody) return bound(othersBody, limit)

  const nextBudget = Math.min(nextBody.length, limit)
  const nextText = nextBody.length <= nextBudget ? nextBody : bound(nextBody, nextBudget)
  const gap = othersBody ? 2 : 0
  const othersBudget = Math.max(0, limit - nextText.length - gap)
  const othersText = othersBody && othersBudget >= 200 ? bound(othersBody, othersBudget) : ''
  const body = [othersText, nextText].filter(Boolean).join('\n\n')
  return body.length <= limit ? body : bound(body, limit)
}

/** 读状态文档并生成摘要；文件不存在 / 读不了返回空串。 */
export async function readStatusSummary({ cwd, fs, name, limit = DEFAULT_SUMMARY_LIMIT }) {
  try {
    const target = await fs.resolve(join(cwd, name))
    const info = await fs.stat(target)
    if (info === undefined || info === null) return ''
    return statusSummary(await fs.readText(target), limit)
  } catch {
    return ''
  }
}

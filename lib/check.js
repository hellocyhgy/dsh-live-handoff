/**
 * 交接文档体检：纯函数，只看传进来的快照，不碰文件系统。
 *
 * 规则偏宽松——文档是用户手写的，格式本来就自由，所以大部分问题报 WARN（能继续用，
 * 只是下次新对话会少吃一点上下文）；只有「新对话接不上」这一类才 FAIL。
 *
 * 判断分三层，改动时先确认自己在哪层：
 * 1. 标记层：`.handoff.json` 能不能解析、工作区是不是被关掉了；
 * 2. 文件层：四个文档在不在，标记里登记过的有没有丢；
 * 3. 内容层：必备小节、最近完成条数与日期、下一步有没有条目、摘要会不会截断、
 *    正文引用的 .md 是否存在、版本号与 package.json 是否一致。
 */

import { DEFAULT_WORDS } from './config.js'
import { DEFAULT_SUMMARY_LIMIT, splitSections, statusSummary } from './summary.js'

/** 新对话靠这几个小节接上；缺了「下一步」就真的接不上，所以只有它是 FAIL。 */
export const REQUIRED_SECTIONS = Object.freeze([
  { key: '项目定义', level: 'WARN' },
  { key: '当前版本', level: 'INFO' },
  { key: '最近完成', level: 'WARN' },
  { key: '下一步', level: 'FAIL' },
])

const LEVEL_ORDER = { FAIL: 0, WARN: 1, INFO: 2 }
const ENTRY = /^\s*(?:[-*+]|\d+[.)])\s+/
const DATE = /\b\d{4}-\d{1,2}-\d{1,2}\b/
const VERSION = /\b\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?\b/
/** 正文里提到的 .md 文件名；排除前面带 / . - 的（URL 路径、相对路径不做断链检查）。 */
const MD_MENTION = /(?<![\w./-])[\w\u4e00-\u9fa5][\w\u4e00-\u9fa5.-]*\.md/g

/** 从一段 Markdown 里挑出列表条目（去掉列表符号）。 */
function entriesOf(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => ENTRY.test(line))
    .map((line) => line.replace(ENTRY, '').trim())
    .filter((line) => line.length > 0)
}

/** 状态文档正文里提到的 .md 文件名（去重，按出现顺序）。 */
export function referencedFiles(text) {
  const names = []
  for (const match of String(text ?? '').matchAll(MD_MENTION)) {
    const name = match[0]
    if (!names.includes(name)) names.push(name)
  }
  return names
}

function sameWords(words) {
  if (!words || !Array.isArray(words.wrapUp) || !Array.isArray(words.resume)) return true
  return (
    words.wrapUp.join('\u0000') === DEFAULT_WORDS.wrapUp.join('\u0000') &&
    words.resume.join('\u0000') === DEFAULT_WORDS.resume.join('\u0000')
  )
}

/**
 * @param {object} input
 * @param {object} [input.marker] 解析后的 `.handoff.json`（没有传 undefined）
 * @param {string} [input.markerError] 解析失败的原文
 * @param {Record<string, string>} [input.files] 本次应该存在的文档（kind -> 文件名）
 * @param {Record<string, boolean>} [input.present] 哪些文档真的存在（文件名 -> bool）
 * @param {string} [input.statusText] `交接-状态.md` 的正文
 * @param {{ name: string, exists: boolean }[]} [input.refs] 正文提到的其它文件及其存在性
 * @param {string} [input.packageVersion] 工作区 `package.json` 的版本号（没有就不比对）
 * @param {number} [input.summaryLimit] 摘要上限，默认与 summary.js 一致
 * @param {{ wrapUp: string[], resume: string[] }} [input.words] 生效口令
 */
export function checkHandoff(input = {}) {
  const {
    marker,
    markerError,
    files = {},
    present = {},
    statusText = '',
    refs = [],
    packageVersion,
    summaryLimit = DEFAULT_SUMMARY_LIMIT,
    words,
  } = input

  const findings = []
  const add = (level, code, message, fix) => findings.push({ level, code, message, fix })

  // ---------------------------------------------------------------- 文件层
  let presentCount = 0
  const documents = []
  for (const [kind, name] of Object.entries(files)) {
    const exists = present[name] === true
    documents.push({ kind, name, exists })
    if (exists) {
      presentCount += 1
      continue
    }
    if (kind === 'status') {
      add('FAIL', 'status-missing', `${name} 不存在：没有它就没有任何交接上下文`, '新开一个会话让插件补建，或按模板手写')
    } else {
      add('WARN', 'file-missing', `${name} 不存在`, '新开一个会话让插件补建，或按模板手写')
    }
  }

  const declared = Array.isArray(marker?.files) ? marker.files : []
  const managed = new Set(Object.values(files))
  for (const name of declared) {
    if (typeof name !== 'string' || name.trim() === '') continue
    if (present[name] === true || managed.has(name)) continue
    add('WARN', 'marker-file-gone', `.handoff.json 登记过 ${name}，但工作区里没有`, '补回来，或把这条从 .handoff.json 的 files 里删掉')
  }

  // ---------------------------------------------------------------- 标记层
  // 文档齐、只是没有标记文件：多半是手写或旧版建的，插件仍按默认配置工作，不该吓人
  const allManaged = Object.keys(files).length > 0 && Object.keys(files).every((kind) => present[files[kind]] === true)
  if (markerError) {
    add('FAIL', 'marker-invalid', `.handoff.json 解析失败：${markerError}`, '修好 JSON；修不了就删掉它，下次开会话插件重建')
  } else if (!marker) {
    if (allManaged) {
      add(
        'INFO',
        'marker-missing',
        '没找到 .handoff.json：文档都在，插件按默认配置工作（多半是手写或旧版建的）',
        '不影响使用；要按工作区开关或改口令，就放一个 .handoff.json 在那（插件建文档时会自动写）',
      )
    } else {
      add(
        'WARN',
        'marker-missing',
        '没找到 .handoff.json，本工作区看起来没被插件初始化过',
        '新开一个会话让插件自动建文档；不想让插件管就忽略这条',
      )
    }
  } else if (marker.enabled === false) {
    add(
      'INFO',
      'workspace-disabled',
      '本工作区已停用（enabled=false）：插件不自动建文档、也不挂协议',
      '要恢复就把 .handoff.json 里的 enabled 改成 true',
    )
  }

  // ---------------------------------------------------------------- 内容层
  const sections = statusText.trim() ? splitSections(statusText) : []
  const sectionOf = (key) => sections.find((section) => section.title.includes(key))

  for (const want of REQUIRED_SECTIONS) {
    if (sectionOf(want.key)) continue
    const fix =
      want.key === '下一步'
        ? '补一段「## 下一步」，编号写清楚；新对话靠它接着做'
        : `补一段「## ${want.key}」`
    add(want.level, `section-missing:${want.key}`, `交接-状态.md 缺「${want.key}」小节`, fix)
  }

  const recent = sectionOf('最近完成')
  if (recent) {
    const entries = entriesOf(recent.body.join('\n'))
    if (entries.length > 3) {
      add('WARN', 'recent-too-many', `「最近完成」有 ${entries.length} 条，超过 3 条`, '压成 3 条以内；旧的挪到 CHANGELOG.md 或 进度.md')
    }
    const undated = entries.filter((entry) => !DATE.test(entry))
    if (undated.length > 0) {
      add('WARN', 'recent-no-date', `${undated.length} 条「最近完成」没写日期`, `每条前面补 YYYY-MM-DD，例：${undated[0].slice(0, 24)}`)
    }
  }

  const next = sectionOf('下一步')
  if (next && entriesOf(next.body.join('\n')).length === 0) {
    add('WARN', 'next-empty', '「下一步」里没有条目（编号列表）', '至少写一条具体动作，新对话从它开始做')
  }

  if (statusText.trim() && statusSummary(statusText, summaryLimit).includes('摘要已截断')) {
    add(
      'WARN',
      'summary-truncated',
      `状态文档的摘要超过 ${summaryLimit} 字符，会被截断，新对话可能读不到后半段`,
      '压短「项目定义」「当前版本」；细节挪到 计划.md 或 进度.md',
    )
  }

  const seen = new Set()
  for (const ref of refs) {
    if (!ref || typeof ref.name !== 'string' || seen.has(ref.name)) continue
    seen.add(ref.name)
    if (ref.exists !== false) continue
    add('WARN', 'broken-reference', `正文提到 ${ref.name}，工作区里没有这个文件`, '改掉这个名字，或把文件补上')
  }

  const versionSection = sectionOf('当前版本')
  const claimed = versionSection ? VERSION.exec(versionSection.body.join('\n'))?.[0] : undefined
  if (typeof packageVersion === 'string' && claimed && claimed !== packageVersion) {
    add(
      'WARN',
      'version-drift',
      `「当前版本」写的是 ${claimed}，package.json 是 ${packageVersion}`,
      '更新「当前版本」这一节；收工前对一下版本号',
    )
  }

  if (words && !sameWords(words)) {
    add(
      'INFO',
      'custom-words',
      `自定义口令：收工 = ${words.wrapUp.join(' / ')}；继续 = ${words.resume.join(' / ')}`,
      '协议段已经跟着这份口令走，文档不用改',
    )
  }

  // ---------------------------------------------------------------- 汇总
  const counts = { fail: 0, warn: 0, info: 0 }
  for (const finding of findings) {
    if (finding.level === 'FAIL') counts.fail += 1
    else if (finding.level === 'WARN') counts.warn += 1
    else counts.info += 1
  }
  findings.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
  const verdict = counts.fail > 0 ? 'FAIL' : counts.warn > 0 ? 'WARN' : 'PASS'
  const total = Object.keys(files).length

  return {
    verdict,
    summary: `${counts.fail} FAIL / ${counts.warn} WARN / ${counts.info} INFO（${presentCount}/${total} 个文档在位）`,
    counts,
    documents,
    findings: findings.slice(0, 40),
  }
}

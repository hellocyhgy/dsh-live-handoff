/**
 * 注入给模型的交接协议文本（常驻 systemPrompt 段），三种形态：
 * - protocol：常驻协议（实时写 + 口令规则）
 * - freshInit：本次真的新建了文件时的首轮告知（叠加在协议前面）
 * - resume：新对话、文档已存在时的自动接上（有界摘要 + 协议）
 * 都通过 agent 作用域的 systemPrompt.section 注入，不进会话日志、不伪造 user 消息。
 */

import { DEFAULT_WORDS } from './config.js'

function listNames(files) {
  return Object.values(files).map((name) => `\`${name}\``).join('、')
}

function quoteWords(list) {
  return list.map((word) => `\`${word}\``).join(' / ')
}

/** 口令判定：去掉空白与首尾标点、忽略结尾的「吧 / 了 / 呀 / 嘛 / 哈」后，整条消息等于某个口令词。 */
export function isCommandWord(text, list) {
  if (typeof text !== 'string' || !Array.isArray(list)) return false
  const normalize = (value) =>
    value
      .replace(/[\s\u3000]+/g, '')
      .replace(/^[。．.！!，,、；;：:…~～]+|[。．.！!，,、；;：:…~～]+$/g, '')
      .replace(/[吧了呢呀嘛哈]+$/u, '')
  const normalized = normalize(text)
  return normalized.length > 0 && list.some((word) => normalize(word) === normalized)
}

export function protocolText({ cwd, files, words = DEFAULT_WORDS }) {
  const names = listNames(files)
  const where = cwd ? `（\`${cwd}\`）` : ''
  const wrap = quoteWords(words.wrapUp)
  const resume = quoteWords(words.resume)
  return [
    '<交接文档协议>',
    `本工作区${where}由 dsh-live-handoff 维护交接文档：${names}。`,
    '「实时写」是硬要求：每完成一个里程碑、每次拍板，立刻写盘；不要攒到最后，也不要等用户提醒。',
    `1. 用户聊出目标 / 范围 / 路线图：先更新 \`${files.plan}\`（目标 / 非目标 / 路线图 / 待决问题 / 决策记录），再在 \`${files.status}\` 的「项目定义」写摘要和下一步。只留在对话里的规划等于没发生。`,
    `2. 有实质进展：在 \`${files.progress}\` 追加一行（日期 + 一句话）。`,
    `3. 只有用户可见的行为 / 版本变化才写 \`${files.changelog}\`；规划与讨论不写进去。`,
    '4. 增量编辑这些文件，不要整文件覆盖；不要动用户的其它文件；不要覆盖用户手写的内容。',
    '口令只在用户消息整条就是口令词时生效（忽略空白、首尾标点，结尾的「吧 / 了 / 呀」也忽略）；其它情况当普通内容，不要误触发：',
    `- 收工 = ${wrap}。做法是「收敛整理」：把本次对话累积的进展压成 \`${files.status}\` 的「最近 3 条」与有序「下一步」；有新规划一并写 \`${files.plan}\`；\`${files.progress}\` 追加一行；如果这是 git 仓库，提交本次改动（feat: / fix: / chore:），有远端就推送；最后只回一句「已保存」。`,
    `- 继续 = ${resume}。做法：先读 \`${files.status}\` 与 \`${files.plan}\`，从「下一步」第 1 条接着做，不要重新问项目背景。`,
    '口令可在工作区 `.handoff.json` 的 `words` 里改；把 `enabled` 设为 `false` 可让本工作区停用（不影响其它工作区）。',
    '</交接文档协议>',
  ].join('\n')
}

export function freshInitText({ cwd, created, files, words = DEFAULT_WORDS }) {
  const list = created.map((name) => `\`${name}\``).join('、')
  const wrap = quoteWords(words.wrapUp)
  const resume = quoteWords(words.resume)
  return [
    '<交接文档初始化>',
    `本次会话是第一次打开工作区${cwd ? ` \`${cwd}\`` : ''}：dsh-live-handoff 已默认初始化（无需用户手动执行），新建了：${list}。`,
    '请在**本轮回复的开头**用一句话说明「本次已默认初始化交接文档」，并列出这些文件；只在本轮提一次，后续不要重复。',
    `同时告诉用户两个口令：打 ${wrap} 收工（收敛整理），打 ${resume} 继续（从上次的「下一步」接着做）；口令可在 .handoff.json 的 words 里改，也可以把 enabled 设为 false 关掉本工作区。`,
    '',
    protocolText({ cwd, files, words }),
    '</交接文档初始化>',
  ].join('\n')
}

export function resumeText({ cwd, files, summary, words = DEFAULT_WORDS }) {
  const where = cwd ? ` \`${cwd}\`` : ''
  return [
    '<交接上下文>',
    `本次是新对话，工作区${where}的交接文档已存在。下面是从 \`${files.status}\` 载入的摘要（有界，可能截断）：`,
    '',
    '```markdown',
    summary && summary.trim() ? summary : '（摘要为空：交接文档里还没有内容）',
    '```',
    '请直接按「下一步」第 1 条接着做，不要重新问项目背景；用户有新的指令时以用户为准。',
    '',
    protocolText({ cwd, files, words }),
    '</交接上下文>',
  ].join('\n')
}

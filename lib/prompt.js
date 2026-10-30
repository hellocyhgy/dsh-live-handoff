/**
 * 两段提示词：
 * - protocol：常驻的落盘/收工纪律
 * - freshInit：本次真的新建了文件时，叠在 protocol 前面的「首轮告知」指令
 * 都通过 agent 作用域的 systemPrompt.section 注入，不进会话日志、不伪造 user 消息。
 */

function listNames(files) {
  return Object.values(files).map((name) => `\`${name}\``).join('、')
}

export function protocolText({ cwd, files }) {
  const names = listNames(files)
  const where = cwd ? `（\`${cwd}\`）` : ''
  return [
    '<交接文档协议>',
    `本工作区${where}由 dsh-handover 维护交接文档：${names}。`,
    '按下列纪律执行，不要等用户提醒：',
    `1. 用户聊出目标 / 范围 / 路线图：先更新 \`${files.plan}\`（目标 / 非目标 / 路线图 / 待决问题 / 决策记录），再在 \`${files.status}\` 的「项目定义」写摘要和下一步。只留在对话里的规划等于没发生。`,
    `2. 只有用户可见的行为 / 版本变化才写 \`${files.changelog}\`；规划与讨论不写进去。`,
    `3. 有实质进展时在 \`${files.progress}\` 追加一行。`,
    `4. 用户说「收工」：刷新 \`${files.status}\`（最近 3 条 + 下一步）、\`${files.plan}\`（若有新规划）、\`${files.changelog}\`（用户可见变化）、\`${files.progress}\`，然后回复已保存。`,
    '5. 用增量编辑修改这些文件，不要整文件覆盖；不要动用户的其它文件。',
    '</交接文档协议>',
  ].join('\n')
}

export function freshInitText({ cwd, created, files }) {
  const list = created.map((name) => `\`${name}\``).join('、')
  return [
    '<交接文档初始化>',
    `本次会话是第一次打开工作区${cwd ? ` \`${cwd}\`` : ''}：dsh-handover 已默认初始化（无需用户手动执行），新建了：${list}。`,
    '请在**本轮回复的开头**用一句话说明「本次已默认初始化交接文档」，并列出这些文件；只在本轮提一次，后续不要重复。',
    '然后按下面的纪律继续工作。',
    '',
    protocolText({ cwd, files }),
    '</交接文档初始化>',
  ].join('\n')
}

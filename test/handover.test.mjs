import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { DEFAULT_WORDS, managedFiles, resolveConfig } from '../lib/config.js'
import { apply } from '../lib/index.js'
import { dangerousDirectory, ensureDocs, today } from '../lib/init.js'
import { freshInitText, isCommandWord, protocolText, resumeText } from '../lib/prompt.js'
import { loadSettings, needsMarkerWrite } from '../lib/settings.js'
import { statusSummary } from '../lib/summary.js'
import { renderTemplate } from '../lib/template.js'
import { fakeAgent, fakeCtx, nodeFs, tempDir } from './helpers.mjs'

const FILES = managedFiles(resolveConfig({}))
const VERSION = '0.3.0'

async function cleanup(dir) {
  await rm(dir, { recursive: true, force: true })
}

async function readDoc(dir, name) {
  return readFile(join(dir, name), 'utf8')
}

async function writeMarkerFile(dir, payload) {
  await writeFile(join(dir, '.handoff.json'), JSON.stringify(payload, null, 2), 'utf8')
}

/** 启动一个最小插件实例：返回 ctx 与触发事件的助手。 */
function bootPlugin({ cwd, config = {}, roots } = {}) {
  const fs = nodeFs()
  const agents = roots ? { roots: () => roots } : undefined
  const ctx = fakeCtx({ fs, cwd, agents })
  apply(ctx, config)
  return { ctx, fs }
}

// ---------------------------------------------------------------- 纯函数

test('模板渲染：四个模板都含关键小节且变量被替换', () => {
  const vars = { date: '2026-10-30', cwdName: 'demo', version: VERSION }
  const status = renderTemplate('status', vars)
  assert.match(status, /交接状态/)
  assert.match(status, /最近完成/)
  assert.match(status, /2026-10-30/)
  assert.match(status, /dsh-live-handoff 0\.3\.0/)
  assert.match(renderTemplate('plan', vars), /路线图/)
  assert.match(renderTemplate('changelog', vars), /Changelog/)
  assert.match(renderTemplate('progress', vars), /进度/)
  assert.doesNotMatch(status, /\{date\}/)
})

test('dangerousDirectory：盘根与 home 被拦，普通目录放行', async () => {
  if (process.platform === 'win32') assert.equal(dangerousDirectory('C:\\'), 'root')
  assert.equal(dangerousDirectory(homedir()), 'home')
  const dir = await tempDir()
  try {
    assert.equal(dangerousDirectory(dir), undefined)
  } finally {
    await cleanup(dir)
  }
})

test('口令判定：整条匹配、容忍空白与首尾标点、忽略结尾语气词、不误伤长句', () => {
  assert.equal(isCommandWord('收工', DEFAULT_WORDS.wrapUp), true)
  assert.equal(isCommandWord(' 收工。', DEFAULT_WORDS.wrapUp), true)
  assert.equal(isCommandWord('收工吧', DEFAULT_WORDS.wrapUp), true)
  assert.equal(isCommandWord('下班了', DEFAULT_WORDS.wrapUp), true)
  assert.equal(isCommandWord('收工收工', DEFAULT_WORDS.wrapUp), false)
  assert.equal(isCommandWord('1 小时后再说', DEFAULT_WORDS.wrapUp), false)
  assert.equal(isCommandWord('2', DEFAULT_WORDS.resume), false)
  assert.equal(isCommandWord('继续', DEFAULT_WORDS.resume), true)
  assert.equal(isCommandWord('继续吧', DEFAULT_WORDS.resume), true)
  assert.equal(isCommandWord('存档', ['存档']), true)
  assert.equal(isCommandWord('', DEFAULT_WORDS.wrapUp), false)
})

test('statusSummary：只留关键小节，超长截断', () => {
  const text = [
    '# 交接状态',
    '',
    '## 项目定义',
    '',
    '- 是什么：演示项目',
    '',
    '## 最近完成（3 条）',
    '',
    '1. 做完了 A',
    '',
    '## 下一步（按序）',
    '',
    '1. 接着做 B',
    '',
    '## 无关小节',
    '',
    '这段不该出现',
  ].join('\n')
  const summary = statusSummary(text)
  assert.match(summary, /演示项目/)
  assert.match(summary, /做完了 A/)
  assert.match(summary, /接着做 B/)
  assert.doesNotMatch(summary, /无关小节/)

  const huge = 'x'.repeat(5000)
  const bounded = statusSummary(huge, 100)
  assert.ok(bounded.length <= 200, `length=${bounded.length}`)
  assert.match(bounded, /截断/)
})

test('statusSummary：前面小节再长也不截掉「下一步」', () => {
  const big = 'x'.repeat(6000)
  const text = `# 交接状态\n\n## 项目定义\n\n${big}\n\n## 下一步（按序）\n\n1. 接着做 E\n2. 再做 F\n`
  const summary = statusSummary(text, 2000)
  assert.match(summary, /接着做 E/)
  assert.match(summary, /再做 F/)
  assert.ok(summary.length <= 2100, `length=${summary.length}`)
})

test('prompt：协议含实时写与口令，首轮告知含新建清单，接上段含摘要', () => {
  const protocol = protocolText({ cwd: 'D:\\demo', files: FILES, words: DEFAULT_WORDS })
  assert.match(protocol, /实时写/)
  assert.match(protocol, /收敛整理/)
  assert.match(protocol, /收工/)
  assert.match(protocol, /继续/)
  assert.match(protocol, /提交/)
  assert.match(protocol, /结尾的「吧 \/ 了 \/ 呀」/)
  assert.match(protocol, /只留在对话里的规划等于没发生/)
  assert.match(protocol, /enabled/)

  const fresh = freshInitText({ cwd: 'D:\\demo', created: ['交接-状态.md', '计划.md'], files: FILES })
  assert.match(fresh, /默认初始化/)
  assert.match(fresh, /交接-状态\.md/)
  assert.match(fresh, /只在本轮提一次/)
  assert.match(fresh, /口令/)

  const resume = resumeText({ cwd: 'D:\\demo', files: FILES, summary: '## 下一步\n1. 做 C' })
  assert.match(resume, /新对话/)
  assert.match(resume, /做 C/)
  assert.match(resume, /不要重新问项目背景/)
})

test('ensureDocs：第一次全建、第二次全跳过', async () => {
  const dir = await tempDir()
  try {
    const fs = nodeFs()
    const first = await ensureDocs({ cwd: dir, fs, files: FILES, version: VERSION, date: '2026-10-30' })
    assert.deepEqual(first.created.sort(), Object.values(FILES).sort())
    assert.deepEqual(first.errors, [])
    const second = await ensureDocs({ cwd: dir, fs, files: FILES, version: VERSION, date: '2026-10-30' })
    assert.deepEqual(second.created, [])
    assert.equal(second.skipped.length, Object.keys(FILES).length)
  } finally {
    await cleanup(dir)
  }
})

// ---------------------------------------------------------------- 插件行为

test('空目录：自动建 4 个文档 + v2 标记文件 + 首轮告知段', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-1')
    await ctx.emit('agent/created', { agent, source: 'startup' })

    for (const name of Object.values(FILES)) assert.ok(existsSync(join(dir, name)), name + ' 应该存在')
    assert.ok(existsSync(join(dir, '.handoff.json')))
    const marker = JSON.parse(await readDoc(dir, '.handoff.json'))
    assert.equal(marker.plugin, 'dsh-live-handoff')
    assert.equal(marker.schemaVersion, 2)
    assert.equal(marker.enabled, true)
    assert.equal(marker.files.length, 4)
    assert.ok(marker.words.wrapUp.includes('收工'))
    assert.ok(marker.words.resume.includes('继续'))
    assert.equal(marker.words.wrapUp.includes('1'), false)

    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-live-handoff/fresh-init')
    assert.match(registered[0].text, /默认初始化/)
    assert.match(registered[0].text, /实时写/)
    assert.match(await readDoc(dir, '交接-状态.md'), /自动初始化/)
  } finally {
    await cleanup(dir)
  }
})

test('已有文档：不重写、不写标记，挂「自动接上」段', async () => {
  const dir = await tempDir()
  try {
    for (const name of Object.values(FILES)) await writeFile(join(dir, name), 'original', 'utf8')
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-2')
    await ctx.emit('agent/created', { agent, source: 'startup' })

    assert.equal(await readDoc(dir, '交接-状态.md'), 'original')
    assert.equal(existsSync(join(dir, '.handoff.json')), false)
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-live-handoff/resume')
    assert.doesNotMatch(registered[0].text, /默认初始化/)
    assert.match(registered[0].text, /新对话/)
    assert.match(registered[0].text, /original/)
    assert.match(registered[0].text, /实时写/)
  } finally {
    await cleanup(dir)
  }
})

test('已有文档带「下一步」：自动接上的摘要包含下一步内容', async () => {
  const dir = await tempDir()
  try {
    await writeFile(
      join(dir, '交接-状态.md'),
      '## 项目定义\n\n- 是什么：演示\n\n## 下一步（按序）\n\n1. 接着做 D\n',
      'utf8',
    )
    // 其余文档都存在，避免触发“新建文件”的首轮告知
    for (const name of ['计划.md', 'CHANGELOG.md', '进度.md']) await writeFile(join(dir, name), 'original', 'utf8')
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-2b')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    const text = registered[0].text
    assert.match(text, /接着做 D/)
    assert.doesNotMatch(text, /默认初始化/)
  } finally {
    await cleanup(dir)
  }
})

test('首轮结束：fresh-init 被拆掉，换成常驻 protocol', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-3')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    const fresh = registered[0]

    await ctx.emit('session/event', { id: 'session-3' }, { type: 'turn/end' })
    assert.equal(fresh.disposed, true)
    assert.equal(registered.length, 2)
    assert.equal(registered[1].name, 'dsh-live-handoff/protocol')
    assert.doesNotMatch(registered[1].text, /默认初始化/)

    await ctx.emit('session/event', { id: 'session-3' }, { type: 'turn/end' })
    assert.equal(registered.length, 2)
  } finally {
    await cleanup(dir)
  }
})

test('autoInit: false：完全不碰用户目录', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir, config: { autoInit: false } })
    const { agent, registered } = fakeAgent('session-4')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.equal(existsSync(join(dir, '计划.md')), false)
    assert.equal(registered.length, 0)
  } finally {
    await cleanup(dir)
  }
})

test('createProgress: false：只建三个文档，标记里没有进度', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir, config: { createProgress: false } })
    const { agent } = fakeAgent('session-5')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.ok(existsSync(join(dir, '计划.md')))
    assert.equal(existsSync(join(dir, '进度.md')), false)
    const marker = JSON.parse(await readDoc(dir, '.handoff.json'))
    assert.equal(marker.files.includes('进度.md'), false)
  } finally {
    await cleanup(dir)
  }
})

test('标记文件 createProgress: false：工作区级关掉进度文档，协议也不再提它', async () => {
  const dir = await tempDir()
  try {
    await writeMarkerFile(dir, { schemaVersion: 2, plugin: 'dsh-live-handoff', enabled: true, createProgress: false })
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-5b')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.ok(existsSync(join(dir, '交接-状态.md')))
    assert.equal(existsSync(join(dir, '进度.md')), false)
    assert.doesNotMatch(registered[0].text, /进度\.md/)
  } finally {
    await cleanup(dir)
  }
})

test('子代理：文件照建，但不做首轮告知', async () => {
  const dir = await tempDir()
  try {
    const rootAgent = { id: 'root' }
    const { ctx } = bootPlugin({ cwd: dir, roots: [rootAgent] })
    const { agent, registered } = fakeAgent('child')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.ok(existsSync(join(dir, '交接-状态.md')))
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-live-handoff/protocol')
  } finally {
    await cleanup(dir)
  }
})

test('子代理（DSH 0.3.x 深度）：按 delegationDepth / subagentDepth 识别，不做首轮告知', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir })
    const child = fakeAgent('child-030', { session: { header: { delegationDepth: 1 } } })
    await ctx.emit('agent/created', { agent: child.agent, source: 'startup' })
    assert.equal(child.registered.length, 1)
    assert.equal(child.registered[0].name, 'dsh-live-handoff/protocol')

    const child2 = fakeAgent('child-030b', { options: { subagentDepth: 2 } })
    await ctx.emit('agent/created', { agent: child2.agent, source: 'clear' })
    assert.equal(child2.registered.length, 1)
    assert.equal(child2.registered[0].name, 'dsh-live-handoff/protocol')
  } finally {
    await cleanup(dir)
  }
  const rootDir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: rootDir })
    const root = fakeAgent('root-030', { session: { header: { delegationDepth: 0 } }, options: { subagentDepth: 0 } })
    await ctx.emit('agent/created', { agent: root.agent, source: 'startup' })
    assert.equal(root.registered.length, 1)
    assert.equal(root.registered[0].name, 'dsh-live-handoff/fresh-init')
  } finally {
    await cleanup(rootDir)
  }
})

test('初始化抛错不外泄：fs 不可用时 create 照常完成', async () => {
  const dir = await tempDir()
  try {
    const ctx = fakeCtx({ fs: undefined, cwd: dir })
    apply(ctx, {})
    const { agent, registered } = fakeAgent('session-6')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.equal(registered.length, 0)
    assert.equal(existsSync(join(dir, '计划.md')), false)
  } finally {
    await cleanup(dir)
  }
})

test('日期变量使用本地日期', () => {
  assert.equal(today(new Date(2026, 9, 30)), '2026-10-30')
})

// ---------------------------------------------------------------- 开关 / 口令 / 自动补

test('enabled: false：不建文件不挂段；中途打开当场生效；再关掉当场拆除', async () => {
  const dir = await tempDir()
  try {
    await writeMarkerFile(dir, { schemaVersion: 2, plugin: 'dsh-live-handoff', enabled: false })
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-7')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.equal(existsSync(join(dir, '计划.md')), false)
    assert.equal(registered.length, 0)

    // 中途打开：下一步就补建文档并挂协议
    await writeMarkerFile(dir, { schemaVersion: 2, plugin: 'dsh-live-handoff', enabled: true })
    await ctx.emit('session/event', { id: 'session-7' }, { type: 'turn/start' })
    assert.ok(existsSync(join(dir, '计划.md')))
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-live-handoff/protocol')

    // 再关掉：段被拆掉，文件保留
    await writeMarkerFile(dir, { schemaVersion: 2, plugin: 'dsh-live-handoff', enabled: false })
    await ctx.emit('session/event', { id: 'session-7' }, { type: 'turn/end' })
    await ctx.emit('session/event', { id: 'session-7' }, { type: 'turn/start' })
    assert.equal(registered[0].disposed, true)
    assert.ok(existsSync(join(dir, '计划.md')))
  } finally {
    await cleanup(dir)
  }
})

test('自定义口令：首轮告知与后续协议都跟着 words 走', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-8')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.match(registered[0].text, /收工/)

    await writeMarkerFile(dir, { schemaVersion: 2, plugin: 'dsh-live-handoff', enabled: true, words: { wrapUp: ['存档'] } })
    await ctx.emit('session/event', { id: 'session-8' }, { type: 'turn/start' })
    const latest = registered.at(-1)
    assert.equal(latest.name, 'dsh-live-handoff/protocol')
    assert.match(latest.text, /存档/)
  } finally {
    await cleanup(dir)
  }
})

test('文档被删：下一次 turn/start 自动补回来', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent } = fakeAgent('session-9')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    await unlink(join(dir, '计划.md'))
    await ctx.emit('session/event', { id: 'session-9' }, { type: 'turn/start' })
    assert.ok(existsSync(join(dir, '计划.md')))
  } finally {
    await cleanup(dir)
  }
})

test('设置读取：标记文件优先于插件配置', async () => {
  const dir = await tempDir()
  try {
    await writeMarkerFile(dir, { schemaVersion: 2, enabled: false, words: { resume: ['来吧'] } })
    const fs = nodeFs()
    const config = resolveConfig({ words: { wrapUp: ['结束吧'] } })
    const settings = await loadSettings({ cwd: dir, fs, marker: '.handoff.json', config })
    assert.equal(settings.enabled, false)
    assert.deepEqual(settings.words.wrapUp, ['结束吧'])
    assert.deepEqual(settings.words.resume, ['来吧'])
    assert.equal(needsMarkerWrite({ stored: settings.stored, created: [] }), false)
  } finally {
    await cleanup(dir)
  }
})

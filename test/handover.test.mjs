import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { managedFiles, resolveConfig } from '../lib/config.js'
import { apply } from '../lib/index.js'
import { dangerousDirectory, ensureDocs, today } from '../lib/init.js'
import { freshInitText, protocolText } from '../lib/prompt.js'
import { renderTemplate } from '../lib/template.js'
import { fakeAgent, fakeCtx, nodeFs, tempDir } from './helpers.mjs'

const FILES = managedFiles(resolveConfig({}))
const VERSION = '0.1.0'

async function cleanup(dir) {
  await rm(dir, { recursive: true, force: true })
}

async function readDoc(dir, name) {
  return readFile(join(dir, name), 'utf8')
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
  assert.match(status, /dsh-handover 0\.1\.0/)
  assert.match(renderTemplate('plan', vars), /路线图/)
  assert.match(renderTemplate('changelog', vars), /Changelog/)
  assert.match(renderTemplate('progress', vars), /进度/)
  assert.doesNotMatch(status, /\{date\}/)
})

test('dangerousDirectory：盘根与 home 被拦，普通目录放行', async () => {
  assert.equal(dangerousDirectory('C:\\'), 'root')
  assert.equal(dangerousDirectory(homedir()), 'home')
  const dir = await tempDir()
  try {
    assert.equal(dangerousDirectory(dir), undefined)
  } finally {
    await cleanup(dir)
  }
})

test('prompt：协议含收工纪律，首轮告知含新建清单', () => {
  const protocol = protocolText({ cwd: 'D:\\demo', files: FILES })
  assert.match(protocol, /收工/)
  assert.match(protocol, /计划\.md/)
  assert.match(protocol, /只留在对话里的规划等于没发生/)
  const fresh = freshInitText({ cwd: 'D:\\demo', created: ['\u4ea4\u63a5-\u72b6\u6001.md', '\u8ba1\u5212.md'], files: FILES })
  assert.match(fresh, /默认初始化/)
  assert.match(fresh, /交接-状态\.md/)
  assert.match(fresh, /只在本轮提一次/)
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

test('空目录：自动建 4 个文档 + 标记文件 + 首轮告知段', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-1')
    await ctx.emit('agent/created', { agent, source: 'startup' })

    for (const name of Object.values(FILES)) assert.ok(existsSync(join(dir, name)), name +
      ' \u5e94\u8be5\u5b58\u5728')
    assert.ok(existsSync(join(dir, '.handoff.json')))
    const marker = JSON.parse(await readDoc(dir, '.handoff.json'))
    assert.equal(marker.plugin, 'dsh-handover')
    assert.equal(marker.files.length, 4)

    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-handover/fresh-init')
    assert.match(registered[0].text, /默认初始化/)
    assert.match(registered[0].text, /收工/)
    assert.match(await readDoc(dir, '交接-状态.md'), /自动初始化/)
  } finally {
    await cleanup(dir)
  }
})

test('已有文档：不重写、不告知，只挂常驻协议段', async () => {
  const dir = await tempDir()
  try {
    for (const name of Object.values(FILES)) await writeFile(join(dir, name), 'original', 'utf8')
    const { ctx } = bootPlugin({ cwd: dir })
    const { agent, registered } = fakeAgent('session-2')
    await ctx.emit('agent/created', { agent, source: 'startup' })

    assert.equal(await readDoc(dir, '交接-状态.md'), 'original')
    assert.equal(existsSync(join(dir, '.handoff.json')), false)
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-handover/protocol')
    assert.doesNotMatch(registered[0].text, /默认初始化/)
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
    assert.equal(registered[1].name, 'dsh-handover/protocol')
    assert.doesNotMatch(registered[1].text, /默认初始化/)

    // 第二个 turn/end 不应再重复注册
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

test('createProgress: false：只建三个文档', async () => {
  const dir = await tempDir()
  try {
    const { ctx } = bootPlugin({ cwd: dir, config: { createProgress: false } })
    const { agent } = fakeAgent('session-5')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.ok(existsSync(join(dir, '计划.md')))
    assert.equal(existsSync(join(dir, '进度.md')), false)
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
    assert.equal(registered[0].name, 'dsh-handover/protocol')
  } finally {
    await cleanup(dir)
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

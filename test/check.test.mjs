import assert from 'node:assert/strict'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'

import { checkHandoff, referencedFiles } from '../lib/check.js'
import { DEFAULT_WORDS, managedFiles, resolveConfig } from '../lib/config.js'
import { apply } from '../lib/index.js'
import { TOOL_NAME } from '../lib/tool.js'
import { fakeAgent, fakeCtx, nodeFs, tempDir } from './helpers.mjs'

const FILES = managedFiles(resolveConfig({}))
const MARKER = { schemaVersion: 2, plugin: 'dsh-live-handoff', enabled: true, files: Object.values(FILES) }

const STATUS = [
  '# 交接状态',
  '',
  '## 项目定义',
  '',
  '- 是什么：演示项目',
  '',
  '## 当前版本',
  '',
  '- **0.4.0**（示例）',
  '',
  '## 最近完成（3 条）',
  '',
  '1. 2026-12-14 做完 A',
  '2. 2026-12-13 做完 B',
  '3. 2026-12-12 做完 C',
  '',
  '## 下一步（按序）',
  '',
  '1. 接着做 D',
  '2. 再做 E',
  '',
].join('\n')

function snapshot(overrides = {}) {
  return {
    marker: MARKER,
    files: FILES,
    present: { [FILES.status]: true, [FILES.plan]: true, [FILES.changelog]: true, [FILES.progress]: true },
    statusText: STATUS,
    refs: [],
    packageVersion: undefined,
    words: { wrapUp: [...DEFAULT_WORDS.wrapUp], resume: [...DEFAULT_WORDS.resume] },
    ...overrides,
  }
}

const codes = (result) => result.findings.map((finding) => finding.code)

async function cleanup(dir) {
  await rm(dir, { recursive: true, force: true })
}

/** 建一个“干净”的工作区：四个文档 + 标记文件。 */
async function healthyWorkspace(dir) {
  for (const name of [FILES.plan, FILES.changelog, FILES.progress]) await writeFile(join(dir, name), 'content', 'utf8')
  await writeFile(join(dir, FILES.status), STATUS, 'utf8')
  await writeFile(join(dir, '.handoff.json'), JSON.stringify(MARKER, null, 2), 'utf8')
}

// ---------------------------------------------------------------- 纯函数

test('体检：干净的工作区给 PASS，没有问题条目', () => {
  const result = checkHandoff(snapshot())
  assert.equal(result.verdict, 'PASS')
  assert.deepEqual(result.counts, { fail: 0, warn: 0, info: 0 })
  assert.equal(result.findings.length, 0)
  assert.match(result.summary, /4\/4 个文档在位/)
})

test('体检：缺「下一步」是 FAIL（新对话接不上）', () => {
  const statusText = STATUS.replace(/## 下一步（按序）\n\n1\. 接着做 D\n2\. 再做 E\n/, '')
  const result = checkHandoff(snapshot({ statusText }))
  assert.equal(result.verdict, 'FAIL')
  assert.ok(codes(result).includes('section-missing:下一步'))
  assert.equal(result.findings.find((f) => f.code === 'section-missing:下一步').level, 'FAIL')
})

test('体检：缺「项目定义 / 当前版本 / 最近完成」只报 WARN / INFO', () => {
  const statusText = '## 下一步（按序）\n\n1. 接着做 D\n'
  const result = checkHandoff(snapshot({ statusText }))
  const levels = Object.fromEntries(result.findings.map((f) => [f.code, f.level]))
  assert.equal(levels['section-missing:项目定义'], 'WARN')
  assert.equal(levels['section-missing:当前版本'], 'INFO')
  assert.equal(levels['section-missing:最近完成'], 'WARN')
  assert.equal(result.verdict, 'WARN')
})

test('体检：最近完成超过 3 条、条目缺日期都要报出来', () => {
  const statusText = STATUS.replace(
    '1. 2026-12-14 做完 A\n2. 2026-12-13 做完 B\n3. 2026-12-12 做完 C',
    '1. 2026-12-14 做完 A\n2. 做完 B\n3. 2026-12-12 做完 C\n4. 2026-12-11 做完 D\n5. 2026-12-10 做完 E',
  )
  const result = checkHandoff(snapshot({ statusText }))
  assert.ok(codes(result).includes('recent-too-many'))
  assert.ok(codes(result).includes('recent-no-date'))
  assert.match(result.findings.find((f) => f.code === 'recent-too-many').message, /5 条/)
})

test('体检：下一步小节空着要报', () => {
  const statusText = STATUS.replace('1. 接着做 D\n2. 再做 E\n', '')
  const result = checkHandoff(snapshot({ statusText: statusText + '\n' }))
  assert.ok(codes(result).includes('next-empty'))
})

test('体检：摘要会被截断时给 WARN', () => {
  const statusText = `## 项目定义\n\n${'x'.repeat(5000)}\n\n## 当前版本\n\n- 0.4.0\n\n## 最近完成（3 条）\n\n1. 2026-12-14 A\n\n## 下一步（按序）\n\n1. 接着做 B\n`
  const result = checkHandoff(snapshot({ statusText }))
  assert.ok(codes(result).includes('summary-truncated'))
  assert.equal(result.findings.find((f) => f.code === 'summary-truncated').level, 'WARN')
})

test('体检：正文提到的 .md 不存在报断链，存在的不报', () => {
  const statusText = STATUS + '\n细节见 不存在.md 和 计划.md。\n'
  const result = checkHandoff(
    snapshot({
      statusText,
      refs: [
        { name: '不存在.md', exists: false },
        { name: FILES.plan, exists: true },
      ],
    }),
  )
  const broken = result.findings.filter((f) => f.code === 'broken-reference')
  assert.equal(broken.length, 1)
  assert.match(broken[0].message, /不存在\.md/)
})

test('体检：版本号与 package.json 不一致报 WARN', () => {
  const result = checkHandoff(snapshot({ packageVersion: '0.5.0' }))
  assert.ok(codes(result).includes('version-drift'))
  assert.match(result.findings.find((f) => f.code === 'version-drift').message, /0\.4\.0.*0\.5\.0/)
})

test('体检：标记文件损坏 FAIL、缺失 WARN、已停用 INFO', () => {
  const broken = checkHandoff(snapshot({ marker: undefined, markerError: 'Unexpected token }' }))
  assert.equal(broken.verdict, 'FAIL')
  assert.ok(codes(broken).includes('marker-invalid'))

  const missing = checkHandoff(snapshot({ marker: undefined }))
  assert.ok(codes(missing).includes('marker-missing'))
  // 文档都在、只是没有标记文件：多半手写或旧版建的，只提示不告警
  assert.equal(missing.findings.find((f) => f.code === 'marker-missing').level, 'INFO')
  const missingIncomplete = checkHandoff(snapshot({ marker: undefined, present: { [FILES.status]: true } }))
  assert.equal(missingIncomplete.findings.find((f) => f.code === 'marker-missing').level, 'WARN')

  const disabled = checkHandoff(snapshot({ marker: { ...MARKER, enabled: false } }))
  assert.ok(codes(disabled).includes('workspace-disabled'))
  assert.equal(disabled.findings.find((f) => f.code === 'workspace-disabled').level, 'INFO')
})

test('体检：状态文档缺失是 FAIL，其它文档缺失是 WARN', () => {
  const result = checkHandoff(
    snapshot({
      present: { [FILES.plan]: true, [FILES.changelog]: true, [FILES.progress]: true },
      statusText: '',
    }),
  )
  assert.equal(result.verdict, 'FAIL')
  const statusFinding = result.findings.find((f) => f.code === 'status-missing')
  assert.ok(statusFinding)
  assert.equal(statusFinding.level, 'FAIL')
})

test('体检：标记里登记过、后来被删的文件要被发现', () => {
  const result = checkHandoff(
    snapshot({ marker: { ...MARKER, files: [...MARKER.files, '旧文档.md'] }, present: { ...snapshot().present, '旧文档.md': false } }),
  )
  assert.ok(codes(result).includes('marker-file-gone'))
})

test('体检：自定义口令给 INFO，默认口令不报', () => {
  const custom = checkHandoff(snapshot({ words: { wrapUp: ['存档'], resume: ['接着来'] } }))
  assert.ok(codes(custom).includes('custom-words'))
  const normal = checkHandoff(snapshot())
  assert.equal(codes(normal).includes('custom-words'), false)
})

test('referencedFiles：抽出 .md 名字，跳过 URL 与相对路径', () => {
  const text = '见 计划.md、交接-状态.md，还有 https://github.com/x/y/README.md 和 ./a/b.md'
  assert.deepEqual(referencedFiles(text), ['计划.md', '交接-状态.md'])
})

// ---------------------------------------------------------------- 工具接线

test('handoff_check：注册到宿主，执行返回 JSON 体检结果', async () => {
  const dir = await tempDir()
  try {
    await healthyWorkspace(dir)
    const registered = []
    const tools = { register: (spec) => (registered.push(spec), () => {}) }
    const ctx = fakeCtx({ fs: nodeFs(), cwd: dir, tools })
    apply(ctx, {})

    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, TOOL_NAME)
    assert.match(registered[0].description, /只读/)
    assert.equal(typeof registered[0].execute, 'function')

    const result = JSON.parse(await registered[0].execute({}, { agent: { id: 'session-check' } }))
    assert.equal(result.ok, true)
    assert.equal(result.verdict, 'PASS')
    assert.equal(result.workspaceRoot, dir)
    assert.equal(result.documents.length, 4)
    const pluginVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
    assert.equal(result.pluginVersion, pluginVersion)
  } finally {
    await cleanup(dir)
  }
})

test('handoff_check：缺文档 / 缺下一步时按实际文件报 FAIL', async () => {
  const dir = await tempDir()
  try {
    await writeFile(join(dir, FILES.status), '## 项目定义\n\n- 是什么：演示\n', 'utf8')
    await writeFile(join(dir, '.handoff.json'), JSON.stringify(MARKER, null, 2), 'utf8')
    const registered = []
    const ctx = fakeCtx({ fs: nodeFs(), cwd: dir, tools: { register: (spec) => (registered.push(spec), () => {}) } })
    apply(ctx, {})

    const result = JSON.parse(await registered[0].execute({}, { agent: { id: 'session-check-2' } }))
    assert.equal(result.verdict, 'FAIL')
    assert.equal(result.ok, false)
    assert.ok(result.findings.some((f) => f.code === 'section-missing:下一步'))
    assert.ok(result.findings.some((f) => f.code === 'file-missing'))
  } finally {
    await cleanup(dir)
  }
})

test('没有 tools 服务时插件照常工作，只是不注册工具', async () => {
  const dir = await tempDir()
  try {
    const ctx = fakeCtx({ fs: nodeFs(), cwd: dir })
    apply(ctx, {})
    const { agent, registered } = fakeAgent('session-check-3')
    await ctx.emit('agent/created', { agent, source: 'startup' })
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, 'dsh-live-handoff/fresh-init')
  } finally {
    await cleanup(dir)
  }
})

test('handoff_check：工作区已停用时如实说明', async () => {
  const dir = await tempDir()
  try {
    await healthyWorkspace(dir)
    await writeFile(join(dir, '.handoff.json'), JSON.stringify({ ...MARKER, enabled: false }, null, 2), 'utf8')
    const registered = []
    const ctx = fakeCtx({ fs: nodeFs(), cwd: dir, tools: { register: (spec) => (registered.push(spec), () => {}) } })
    apply(ctx, {})

    const result = JSON.parse(await registered[0].execute({}, { agent: { id: 'session-check-4' } }))
    assert.equal(result.enabled, false)
    assert.ok(result.findings.some((f) => f.code === 'workspace-disabled'))
  } finally {
    await cleanup(dir)
  }
})

/** 测试替身：把 ctx.fs / workingDirectory / agents 换成可控实现，文件落到真实临时目录。 */

import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export function nodeFs() {
  return {
    async resolve(path) {
      return { path }
    },
    async stat(target) {
      try {
        const info = await stat(target.path)
        return { isFile: info.isFile() }
      } catch {
        return undefined
      }
    },
    async writeText(target, content) {
      await mkdir(dirname(target.path), { recursive: true })
      await writeFile(target.path, content, 'utf8')
    },
    async readText(target) {
      return readFile(target.path, 'utf8')
    },
  }
}

export async function tempDir() {
  return mkdtemp(join(tmpdir(), 'dsh-live-handoff-'))
}

export function fakeAgent(id, overrides = {}) {
  const registered = []
  const ctx = {
    effect(fn) {
      return fn()
    },
    systemPrompt: {
      section(section) {
        registered.push(section)
        return () => {
          section.disposed = true
        }
      },
    },
  }
  return { agent: { id, ctx, ...overrides }, registered }
}

export function fakeCtx({ fs, cwd, agents, tools }) {
  const listeners = new Map()
  const ctx = {
    logger: { warn() {} },
    get(name) {
      if (name === 'fs') return fs
      if (name === 'workingDirectory') return { ensure: async () => cwd }
      if (name === 'agents') return agents
      if (name === 'tools') return tools
      return undefined
    },
    on(event, handler) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      return () => {}
    },
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    async emit(event, ...args) {
      for (const handler of listeners.get(event) ?? []) await handler(...args)
    },
  }
  return ctx
}

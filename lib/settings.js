/**
 * 工作区级的交接设置：`.handoff.json` 既是“插件建过这些文件”的标记，
 * 也是用户可手改的开关（enabled / words）。
 *
 * 读取失败一律退回默认值——设置文件坏了不能影响会话。
 */

import { join } from 'node:path'
import { mergeWords } from './config.js'

export const SCHEMA_VERSION = 2

/** 读标记文件；不存在或损坏返回 undefined。 */
export async function readMarker({ cwd, fs, marker }) {
  try {
    const target = await fs.resolve(join(cwd, marker))
    const info = await fs.stat(target)
    if (info === undefined || info === null) return undefined
    const text = await fs.readText(target)
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed
  } catch {
    return undefined
  }
}

/** 有效设置：默认口令 ← 插件配置 ← 工作区标记文件（后者优先）；createProgress 默认开。 */
export async function loadSettings({ cwd, fs, marker, config }) {
  const stored = await readMarker({ cwd, fs, marker })
  const words = mergeWords(mergeWords(config.words, undefined), stored?.words)
  return {
    enabled: stored?.enabled !== false,
    createProgress: stored?.createProgress !== false,
    words,
    stored,
  }
}

export function settingsKey(settings) {
  return JSON.stringify({ enabled: settings.enabled, createProgress: settings.createProgress, words: settings.words })
}

/** 需要（重新）写标记文件吗：新建了文件，或旧版 schema 需要升级。 */
export function needsMarkerWrite({ stored, created }) {
  if (created.length > 0) return true
  if (!stored) return false
  const schema = Number(stored.schemaVersion ?? 0)
  return !Number.isFinite(schema) || schema < SCHEMA_VERSION
}

/** 写标记文件；保留用户已有的 createdAt / files / enabled，写入失败静默返回 false。 */
export async function writeMarker({ cwd, fs, marker, version, date, created, stored, settings, policy }) {
  try {
    const files = [...new Set([...(Array.isArray(stored?.files) ? stored.files : []), ...created])]
    const payload = {
      schemaVersion: SCHEMA_VERSION,
      plugin: 'dsh-live-handoff',
      version,
      createdAt: typeof stored?.createdAt === 'string' && stored.createdAt ? stored.createdAt : date,
      files,
      enabled: stored?.enabled !== false,
      ...(typeof stored?.createProgress === 'boolean' ? { createProgress: stored.createProgress } : {}),
      words: settings.words,
    }
    const target = await fs.resolve(join(cwd, marker))
    await fs.writeText(target, JSON.stringify(payload, null, 2) + '\n', undefined, undefined, policy)
    return true
  } catch {
    return false
  }
}

/**
 * 插件配置：只做保守合并，未知字段忽略。
 * 行配置来自 cordis.patch.yml 的 config，可以只写想改的字段。
 */

export const DEFAULT_FILES = Object.freeze({
  status: '交接-状态.md',
  plan: '计划.md',
  changelog: 'CHANGELOG.md',
  progress: '进度.md',
})

export const DEFAULT_MARKER = '.handoff.json'

export function resolveConfig(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const files = { ...DEFAULT_FILES }
  if (source.files && typeof source.files === 'object' && !Array.isArray(source.files)) {
    for (const key of Object.keys(DEFAULT_FILES)) {
      const value = source.files[key]
      if (typeof value === 'string' && value.trim().length > 0) files[key] = value.trim()
    }
  }
  return {
    autoInit: source.autoInit !== false,
    announce: source.announce !== false,
    createProgress: source.createProgress !== false,
    force: source.force === true,
    files,
    marker: typeof source.marker === 'string' && source.marker.trim() ? source.marker.trim() : DEFAULT_MARKER,
  }
}

/** 按配置取出本次要保证存在的文件（键 -> 文件名）。 */
export function managedFiles(config) {
  const files = { ...config.files }
  if (!config.createProgress) delete files.progress
  return files
}

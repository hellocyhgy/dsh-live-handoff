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

/** 口令：整条消息等于其中一个词才触发（结尾的「吧 / 了 / 呀」忽略）。文件里的 words 可覆盖。 */
export const DEFAULT_WORDS = Object.freeze({
  wrapUp: Object.freeze(['收工', '收工吧', '先这样', '先这样吧', '今天先到这', '今天就到这', '下班了']),
  resume: Object.freeze(['继续', '继续吧', '接着做', '接着干']),
})

function cleanList(value) {
  if (!Array.isArray(value)) return undefined
  const list = value
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return list.length > 0 ? list : undefined
}

/** 合并口令列表：base 打底，override 里给了哪个键就整组替换。 */
export function mergeWords(base, override) {
  const result = { wrapUp: [...base.wrapUp], resume: [...base.resume] }
  if (override && typeof override === 'object' && !Array.isArray(override)) {
    const wrapUp = cleanList(override.wrapUp)
    if (wrapUp) result.wrapUp = wrapUp
    const resume = cleanList(override.resume)
    if (resume) result.resume = resume
  }
  return result
}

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
    words: mergeWords(DEFAULT_WORDS, source.words),
    marker: typeof source.marker === 'string' && source.marker.trim() ? source.marker.trim() : DEFAULT_MARKER,
  }
}

/** 按配置取出本次要保证存在的文件（键 -> 文件名）。 */
export function managedFiles(config) {
  const files = { ...config.files }
  if (!config.createProgress) delete files.progress
  return files
}

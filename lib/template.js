/**
 * 模板渲染：模板是包内的 markdown 文件，运行时从包目录读；
 * 只做三个变量的简单替换（{date} / {cwdName} / {version}），不做任何 eval。
 */

import { readFileSync } from 'node:fs'

const cache = new Map()

function load(kind) {
  if (!cache.has(kind)) {
    cache.set(kind, readFileSync(new URL(`../templates/${kind}.md`, import.meta.url), 'utf8'))
  }
  return cache.get(kind)
}

export function renderTemplate(kind, vars = {}) {
  const date = vars.date ?? ''
  const cwdName = vars.cwdName ?? ''
  const version = vars.version ?? ''
  return load(kind)
    .replaceAll('{date}', date)
    .replaceAll('{cwdName}', cwdName)
    .replaceAll('{version}', version)
}

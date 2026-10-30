import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const fails = [];
const readIf = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : '');

for (const f of ['AGENTS.md', '交接-状态.md', 'CHANGELOG.md', 'scripts/check-handoff.mjs', 'scripts/recent-changes.mjs']) {
  if (!existsSync(join(root, f))) fails.push('缺少文件：' + f);
}

let version = null;
if (existsSync(join(root, 'package.json'))) {
  try {
    version = String(JSON.parse(readIf('package.json')).version ?? '');
  } catch {
    fails.push('package.json 不是合法 JSON');
  }
}

const status = readIf('交接-状态.md');
const changelog = readIf('CHANGELOG.md');
const agents = readIf('AGENTS.md');

if (version) {
  if (!status.includes(version)) fails.push(`交接-状态.md 没有当前版本 ${version}`);
  const re = new RegExp('^##\\s+' + version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'm');
  if (!re.test(changelog)) fails.push(`CHANGELOG.md 缺少 ## ${version} 条目`);
}
for (const f of ['交接-状态.md', 'CHANGELOG.md']) {
  if (!agents.includes(f)) fails.push('AGENTS.md 没有提到 ' + f);
}
for (const f of ['AGENTS.md', 'CHANGELOG.md']) {
  if (!status.includes(f)) fails.push('交接-状态.md 没有提到 ' + f);
}

if (fails.length) {
  console.error('FAIL handoff:');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('PASS handoff：文档引用' + (version ? '与版本一致（' + version + '）' : '完整（无 package.json，跳过版本校验）'));

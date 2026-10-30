import { readFileSync, existsSync } from 'node:fs';
import { basename } from 'node:path';
import { execFileSync } from 'node:child_process';

let name = basename(process.cwd());
let version = '';
if (existsSync('package.json')) {
  try {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    name = pkg.name || name;
    version = pkg.version || '';
  } catch {
    /* ignore */
  }
}
console.log(name + (version ? ' 当前版本：' + version : ''));
console.log('');
console.log('## 最近提交（git log --oneline -10）');
let git;
try {
  git = execFileSync('git', ['log', '--oneline', '-10'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
} catch {
  try {
    git = execFileSync('C:/Program Files/Git/cmd/git.exe', ['log', '--oneline', '-10'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    git = '（找不到 git；可跳过）\n';
  }
}
console.log(git.trim());
console.log('');
if (existsSync('CHANGELOG.md')) {
  console.log('## CHANGELOG 顶部');
  console.log(readFileSync('CHANGELOG.md', 'utf8').split(/\r?\n/).slice(0, 30).join('\n'));
}

#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

const args = new Set(process.argv.slice(2))
const requireWebDist = args.has('--require-web-dist')

const PRODUCTION_TARGETS = [
  'web/src',
  'windows/src',
  'macos/Sources',
  'ios/Sources',
  'ios/App',
  'android/app/src/main',
  'runtime/src',
]

const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj', '.build', 'build', '.gradle'])
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.cs',
  '.xaml',
  '.swift',
  '.kt',
  '.kts',
  '.xml',
  '.json',
  '.html',
  '.css',
])

const FORBIDDEN_PATTERNS = [
  { name: 'legacy-org-yuanfan', regex: /远帆科技|yuanfan\.example/ },
  { name: 'legacy-org-yunqi', regex: /云栖设计|yunqi\.example/ },
  { name: 'legacy-project-qingyu', regex: /青屿/ },
  { name: 'legacy-persona-names', regex: /林澄|周宁|陈嘉|苏晴|许安|李禾|吴航|宋月|杨帆|陈昕|顾岚/ },
  {
    name: 'legacy-demo-ui-copy',
    regex: /切换演示身份|重置演示数据|本地演示|演示身份|演示企业|演示账号|演示接收人|演示会话|演示空间|离线演示模式/,
  },
  { name: 'legacy-seed-data-symbol', regex: /\bSeedData\b/ },
]

function walkFiles(targetPath, out = []) {
  const stat = fs.statSync(targetPath)
  if (stat.isFile()) {
    out.push(targetPath)
    return out
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(targetPath, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, out)
    } else if (entry.isFile() && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full)
    }
  }
  return out
}

const files = []
for (const rel of PRODUCTION_TARGETS) {
  const abs = path.join(repoRoot, rel)
  if (!fs.existsSync(abs)) {
    console.error(`FAIL: Missing expected production target: ${rel}`)
    process.exit(1)
  }
  walkFiles(abs, files)
}

const webDist = path.join(repoRoot, 'web/dist')
if (fs.existsSync(webDist)) {
  walkFiles(webDist, files)
} else if (requireWebDist) {
  console.error('FAIL: web/dist not found (run `npm run build` in web/ first).')
  process.exit(1)
}

const violations = []

for (const file of files) {
  const rel = path.relative(repoRoot, file)
  const content = fs.readFileSync(file, 'utf8')
  const lines = content.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    for (const rule of FORBIDDEN_PATTERNS) {
      const match = rule.regex.exec(line)
      if (match) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: rule.name,
          matched: match[0],
          excerpt: line.trim().slice(0, 140),
        })
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`FAIL: Found ${violations.length} legacy demo data reference(s) in production code/artifacts:`)
  for (const v of violations.slice(0, 40)) {
    console.error(`  ${v.file}:${v.line} [${v.rule}] matched "${v.matched}" -> ${v.excerpt}`)
  }
  if (violations.length > 40) {
    console.error(`  ... and ${violations.length - 40} more.`)
  }
  process.exit(1)
}

console.log(
  `PASS: Production demo-free verification passed across ${files.length} files` +
    (fs.existsSync(webDist) ? ' (including web/dist).' : '.'),
)

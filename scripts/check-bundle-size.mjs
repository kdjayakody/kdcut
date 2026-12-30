import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const dist = resolve('dist')
const budgetPath = resolve('budgets.json')
const update = process.argv.includes('--update')

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, files)
    else files.push(path)
  }
  return files
}

const sizes = { jsBytes: 0, cssBytes: 0, wasmBytes: 0, totalBytes: 0 }
for (const file of walk(dist)) {
  const bytes = statSync(file).size
  sizes.totalBytes += bytes
  const ext = extname(file)
  if (ext === '.js') sizes.jsBytes += bytes
  if (ext === '.css') sizes.cssBytes += bytes
  if (ext === '.wasm') sizes.wasmBytes += bytes
}

const report = {
  ...sizes,
  files: {
    js: `${(sizes.jsBytes / 1024).toFixed(1)} KiB`,
    css: `${(sizes.cssBytes / 1024).toFixed(1)} KiB`,
    wasm: `${(sizes.wasmBytes / 1024).toFixed(1)} KiB`,
    total: `${(sizes.totalBytes / 1024).toFixed(1)} KiB`,
  },
}

console.log(JSON.stringify(report, null, 2))

if (update) {
  writeFileSync(budgetPath, `${JSON.stringify(sizes, null, 2)}\n`)
  console.log('Updated budgets.json')
  process.exit(0)
}

const budget = JSON.parse(readFileSync(budgetPath, 'utf8'))
const failures = []
for (const key of ['jsBytes', 'cssBytes', 'wasmBytes', 'totalBytes']) {
  if (sizes[key] > budget[key]) {
    failures.push(`${key} ${sizes[key]} exceeds budget ${budget[key]}`)
  }
}

if (failures.length > 0) {
  console.error('Bundle size budget exceeded. Re-run with --update after an intentional increase.')
  for (const line of failures) console.error(' ', line)
  process.exit(1)
}

console.log('Bundle size is within budget.')

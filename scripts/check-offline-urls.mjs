import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const dist = resolve('dist')
const allowedHosts = new Set([
  'github.com',
  'kdjayakody.github.io',
  'www.w3.org',
  'react.dev',
  'reactjs.org',
  'tailwindcss.com',
  'bit.ly',
])
const textExt = new Set(['.html', '.js', '.css', '.webmanifest', '.json', '.svg', '.txt', '.map'])
const urlPattern = /https?:\/\/[^\s"'`)<>\\]+/g

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, files)
    else files.push(path)
  }
  return files
}

const offenders = []
for (const file of walk(dist)) {
  if (!textExt.has(extname(file))) continue
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(urlPattern)) {
    let host = ''
    try {
      host = new URL(match[0].replace(/[.,;]+$/, '')).hostname
    } catch {
      continue
    }
    if (allowedHosts.has(host)) continue
    offenders.push(`${relative(dist, file)}: ${match[0]}`)
  }
}

if (offenders.length > 0) {
  console.error('Built files contain third-party URLs:')
  for (const line of offenders) console.error(' ', line)
  process.exit(1)
}

console.log('No third-party http(s) URLs found in dist/.')

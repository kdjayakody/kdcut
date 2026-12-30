import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const required = process.env.CI === 'true' || process.env.KDCUT_REQUIRE_WASM === '1'

function has(command, args = ['--version']) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  return result.status === 0
}

if (!has('wasm-pack') || !has('rustc')) {
  if (required) {
    console.error('Rust and wasm-pack are required to build the KDCut WebAssembly core.')
    process.exit(1)
  }
  console.warn(
    'Rust/wasm-pack not found; skipping the WebAssembly core. Timeline edits will use the TypeScript fallback.',
  )
  process.exit(0)
}

const result = spawnSync(
  'wasm-pack',
  [
    'build',
    'crates/kdcut-core',
    '--target',
    'web',
    '--release',
    '--out-dir',
    '../../src/engine/pkg',
    '--out-name',
    'kdcut_core',
  ],
  { cwd: root, stdio: 'inherit' },
)

if (result.status !== 0) {
  process.exit(result.status ?? 1)
}

if (!existsSync(resolve(root, 'src/engine/pkg/kdcut_core_bg.wasm'))) {
  console.error('wasm-pack finished without writing kdcut_core_bg.wasm')
  process.exit(1)
}

const simd = spawnSync(
  'wasm-pack',
  [
    'build',
    'crates/kdcut-core',
    '--target',
    'web',
    '--release',
    '--out-dir',
    '../../src/engine/pkg-simd',
    '--out-name',
    'kdcut_core_simd',
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} -C target-feature=+simd128`.trim() },
  },
)

if (simd.status !== 0) {
  process.exit(simd.status ?? 1)
}

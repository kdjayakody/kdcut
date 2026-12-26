import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

test('split accepts both minimum boundaries and rejects shorter fragments', async (t) => {
  const server = await createServer({
    configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, hmr: false },
  })
  t.after(() => server.close())
  const { useProjectStore: store } = await server.ssrLoadModule('/src/store/projectStore.ts')
  store.setState({ persist: () => {} })
  const editor = store.getState()
  editor.addTextOverlay()
  const [clip] = store.getState().clips
  for (const start of [0, 1.2, 10]) {
    for (const offset of [0, 0.09, 0.1, 2.9, 2.91, 3]) {
      store.setState({
        clips: [{ ...clip, start, trimIn: 1, trimOut: 4 }],
        selectedClipId: clip.id, playhead: start + offset,
      })
      editor.splitSelected()
      const { clips, statusMessage } = store.getState()
      if (offset === 0.1 || offset === 2.9) {
        assert.equal(clips.length, 2)
        assert.equal(clips[0].trimOut, clips[1].trimIn)
        assert.equal(clips[0].duration + clips[1].duration, 3)
        assert.equal(clips[1].start, start + offset)
      } else {
        assert.equal(clips.length, 1)
        assert.match(statusMessage, /at least 0\.1 s/)
      }
    }
  }
})

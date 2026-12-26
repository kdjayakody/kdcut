import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

test('timeline edits keep playback within bounds', async (t) => {
  const server = await createServer({
    configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, hmr: false },
  })
  t.after(() => server.close())
  const { useProjectStore: store } = await server.ssrLoadModule('/src/store/projectStore.ts')
  store.setState({ persist: () => {} })
  const editor = store.getState()
  editor.addTextOverlay()
  const id = store.getState().selectedClipId
  editor.setPlayhead(2.5)
  editor.setPlaying(true)
  editor.moveClip(id, 2)
  assert.equal(store.getState().playhead, 2.5)
  assert.equal(store.getState().playing, true)
  editor.setPlayhead(4)
  editor.moveClip(id, 0)
  assert.equal(store.getState().playhead, 3)
  assert.equal(store.getState().playing, false)
  editor.trimClip(id, 'end', 2)
  assert.equal(store.getState().playhead, 2)
  editor.updateClip(id, { duration: 1.5 })
  assert.equal(store.getState().playhead, 1.5)
  editor.deleteSelected()
  assert.equal(store.getState().playhead, 1)
  assert.equal(editor.duration(), 1)
})

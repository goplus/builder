import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import '../../gui/src/assets/wasm/wasm_exec.js'

test('game projects cannot import syscall/js', async () => {
  const go = new globalThis.Go()
  const wasm = await readFile(new URL('../../gui/src/assets/wasm/ispx.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(wasm, go.importObject)
  void go.run(instance)

  function build(source) {
    return globalThis.ispx_build({ 'main.spx': new TextEncoder().encode(source) })
  }
  const game = 'onStart => { println("Ready") }'
  const error = build('import _ "syscall/js"\n' + game)
  assert.ok(error instanceof Error)
  assert.match(error.message, /main\.spx:1:\d+: not found package/)
  assert.equal(build(game), null)
})

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import '../../gui/src/assets/wasm/wasm_exec.js'

test('course programs cannot import syscall/js', async () => {
  const go = new globalThis.Go()
  const wasm = await readFile(new URL('../../gui/src/assets/wasm/xgoexec.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(wasm, go.importObject)
  const ready = Promise.withResolvers()
  globalThis.xbuilder_xgoexec_ready = ready.resolve
  void go.run(instance)
  await ready.promise
  await globalThis.xbuilder_xgoexec_configure('tutorial')

  function build(source) {
    return globalThis.xbuilder_xgoexec_build({ 'main_course.gox': new TextEncoder().encode(source) })
  }
  const course = 'onStart => { showMessage "Ready" }'
  await assert.rejects(build('import _ "syscall/js"\n' + course), /not found package syscall\/js/)
  await build(course)
})

import ispxImports from '@/assets/wasm/ispx-imports.json'
import { parseGoxMod } from '@/utils/xgo/gox-mod'

export const spxSupportedDirectImports = ispxImports

// Keep the classfile registration aligned with tools/ispx/main.go.
export const spxClassFramework = parseGoxMod(`project main.spx Game github.com/goplus/spx/v4 math
class -embed *.spx SpriteImpl
import ai github.com/goplus/builder/tools/ai
`).projects[0]

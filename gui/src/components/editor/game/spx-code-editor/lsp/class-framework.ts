import { parseGoxMod } from '@/utils/xgo/gox-mod'

// Keep these direct imports aligned with the browser game runtime.
export const spxUnsupportedImports = ['syscall/js', 'net/http']

// Keep the classfile registration aligned with tools/ispx/main.go.
export const spxClassFramework = parseGoxMod(`project main.spx Game github.com/goplus/spx/v4 math
class -embed *.spx SpriteImpl
import ai github.com/goplus/builder/tools/ai
`).projects[0]

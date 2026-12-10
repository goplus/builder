import { parseGoxMod } from '@/utils/xgo/gox-mod'

// Keep these paths aligned with the SPX browser runtime's package registration.
// https://github.com/goplus/spx/blob/0564d7f123adcced5e5ee3f85891a44e92aea02a/pkg/ispx/embedded_pkgs.go#L164-L187
export const spxUnsupportedImports = ['syscall/js', 'net/http']

// Keep the classfile registration aligned with tools/ispx/main.go.
export const spxClassFramework = parseGoxMod(`project main.spx Game github.com/goplus/spx/v4 math
class -embed *.spx SpriteImpl
import ai github.com/goplus/builder/tools/ai
`).projects[0]

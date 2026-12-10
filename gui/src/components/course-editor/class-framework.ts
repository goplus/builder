import goxMod from '@xbuilder/tutorial/gox.mod?raw'
import xgoexecImports from '@/assets/wasm/xgoexec-imports.json'
import { parseGoxMod } from '@/utils/xgo/gox-mod'

export const tutorialClassFramework = parseGoxMod(goxMod).projects[0]
export const tutorialSupportedDirectImports = xgoexecImports

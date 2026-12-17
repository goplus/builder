import { SpxRunnerElement } from './SpxRunnerElement'

export { SpxRunnerElement, SpxRunnerCommandError } from './SpxRunnerElement'
export type { SpxRunnerState, SpxRunnerError } from './protocol'

if (customElements.get('spx-runner') == null) customElements.define('spx-runner', SpxRunnerElement)

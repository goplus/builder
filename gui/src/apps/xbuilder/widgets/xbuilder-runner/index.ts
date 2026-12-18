import { XBuilderRunnerElement } from './XBuilderRunnerElement'

export { XBuilderRunnerElement, XBuilderRunnerCommandError } from './XBuilderRunnerElement'
export type { XBuilderRunnerState, XBuilderRunnerError } from './protocol'

if (customElements.get('xbuilder-runner') == null) customElements.define('xbuilder-runner', XBuilderRunnerElement)

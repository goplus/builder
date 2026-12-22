/**
 * Messages exchanged between the `<xbuilder-runner>` element on the embedding page
 * and the runner frame page hosted on the XBuilder origin.
 */

import type { LocaleMessage } from '@/utils/i18n'

export const protocolName = 'xbuilder:runner'
export const protocolVersion = 1

/** Query parameter names used in the frame URL. */
export const frameQuery = {
  owner: 'owner',
  name: 'name',
  /** Origin of the embedding page, used as the only accepted peer origin in the frame. */
  parentOrigin: 'parentOrigin'
} as const

export type XBuilderRunnerError = {
  /** Message suitable for display to users. */
  message: LocaleMessage
  /** Technical details for debugging, only provided by development builds. */
  detail: string | null
}

export type XBuilderRunnerState =
  | { type: 'loading' }
  | { type: 'idle' }
  | { type: 'starting'; progress: number }
  | { type: 'running' }
  /** The game exited by itself. */
  | { type: 'exited' }
  | { type: 'failed'; error: XBuilderRunnerError }

export function isSameState(a: XBuilderRunnerState, b: XBuilderRunnerState) {
  if (a.type !== b.type) return false
  if (a.type === 'starting' && b.type === 'starting') return a.progress === b.progress
  if (a.type === 'failed' && b.type === 'failed') {
    return (
      a.error.detail === b.error.detail &&
      a.error.message.en === b.error.message.en &&
      a.error.message.zh === b.error.message.zh
    )
  }
  return true
}

/**
 * What the embedding page wants the runner to do. The frame applies the latest intent it receives,
 * so requests made while the project loads, or in quick succession, settle on the last one.
 */
export type XBuilderRunnerIntent = {
  /** Whether the game should be running. If it is not, for example after it exited, it is started. */
  playing: boolean
  /** Incremented to request a fresh run, even if the game is running. */
  restart: number
}

export type ParentMessage =
  | { type: 'intent'; intent: XBuilderRunnerIntent }
  /** Whether the frame shows its built-in controls. */
  | { type: 'controls'; visible: boolean }

export type FrameMessage = { type: 'ready' } | { type: 'state'; state: XBuilderRunnerState }

type Envelope<T> = T & { protocol: typeof protocolName; version: typeof protocolVersion }

export function wrapMessage<T extends ParentMessage | FrameMessage>(message: T): Envelope<T> {
  return { ...message, protocol: protocolName, version: protocolVersion }
}

/** Returns the message if `data` is a message of this protocol, otherwise `null`. */
export function unwrapMessage<T extends ParentMessage | FrameMessage>(data: unknown): T | null {
  if (typeof data !== 'object' || data == null) return null
  const envelope = data as Partial<Envelope<T>>
  if (envelope.protocol !== protocolName || envelope.version !== protocolVersion) return null
  const { protocol: _protocol, version: _version, ...message } = envelope
  return message as unknown as T
}

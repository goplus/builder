/**
 * Messages exchanged between the `<spx-runner>` element on the embedding page
 * and the runner frame page hosted on the XBuilder origin.
 */

import type { LocaleMessage } from '@/utils/i18n'

export const protocolName = 'xbuilder:spx-runner'
export const protocolVersion = 1

/** Query parameter names used in the frame URL. */
export const frameQuery = {
  owner: 'owner',
  name: 'name',
  /** Origin of the embedding page, used as the only accepted peer origin in the frame. */
  parentOrigin: 'parentOrigin'
} as const

export type SpxRunnerError = {
  /** Message suitable for display to users. */
  message: LocaleMessage
  /** Technical details for debugging. */
  detail: string | null
}

export type SpxRunnerState =
  | { type: 'loading' }
  | { type: 'idle' }
  | { type: 'starting'; progress: number }
  | { type: 'running' }
  | { type: 'failed'; error: SpxRunnerError }

export type SpxRunnerCommand = 'run' | 'stop' | 'rerun'

export type ParentMessage = { type: 'command'; id: number; command: SpxRunnerCommand }

export type FrameMessage =
  | { type: 'ready' }
  | { type: 'state'; state: SpxRunnerState }
  | { type: 'result'; id: number; error: SpxRunnerError | null }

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

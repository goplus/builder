import type { LocaleMessage } from '@/utils/i18n'
import {
  unwrapMessage,
  wrapMessage,
  type FrameMessage,
  type ParentMessage,
  type SpxRunnerCommand,
  type SpxRunnerError,
  type SpxRunnerState
} from './protocol'

export function toRunnerError(err: unknown, fallbackMessage: LocaleMessage): SpxRunnerError {
  let message = fallbackMessage
  if (typeof err === 'object' && err != null && 'userMessage' in err && err.userMessage != null) {
    message = err.userMessage as LocaleMessage
  }
  const detail = err instanceof Error ? err.message : err == null ? null : String(err)
  return { message, detail }
}

/** Returns `origin` if it is a valid serialized origin, otherwise `null`. */
export function parseOrigin(origin: string | null) {
  if (origin == null) return null
  try {
    return new URL(origin).origin === origin ? origin : null
  } catch {
    return null
  }
}

export type FrameBridge = {
  postState(state: SpxRunnerState): void
  dispose(): void
}

export type FrameBridgeOptions = {
  /** Window of the runner frame. */
  self: Window
  /** Origin of the embedding page. Messages from other origins are ignored. */
  parentOrigin: string
  handleCommand(command: SpxRunnerCommand): Promise<void>
}

const commandFailedMessage: LocaleMessage = { en: 'Failed to control the project', zh: '控制项目失败' }

/** Connects the runner frame to its embedding page, or returns `null` when the frame is not embedded. */
export function connectFrameBridge({ self, parentOrigin, handleCommand }: FrameBridgeOptions): FrameBridge | null {
  const parent = self.parent
  if (parent === self) return null

  function post(message: FrameMessage) {
    parent.postMessage(wrapMessage(message), parentOrigin)
  }

  async function handleMessage(e: MessageEvent) {
    if (e.source !== parent || e.origin !== parentOrigin) return
    const message = unwrapMessage<ParentMessage>(e.data)
    if (message == null || message.type !== 'command') return
    try {
      await handleCommand(message.command)
      post({ type: 'result', id: message.id, error: null })
    } catch (err) {
      post({ type: 'result', id: message.id, error: toRunnerError(err, commandFailedMessage) })
    }
  }

  self.addEventListener('message', handleMessage)
  post({ type: 'ready' })

  return {
    postState(state) {
      post({ type: 'state', state })
    },
    dispose() {
      self.removeEventListener('message', handleMessage)
    }
  }
}

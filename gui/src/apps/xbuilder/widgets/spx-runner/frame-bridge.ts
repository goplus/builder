import type { LocaleMessage } from '@/utils/i18n'
import { Exception } from '@/utils/exception'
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
  const message = (err instanceof Exception ? err.userMessage : null) ?? fallbackMessage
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

const commandFailedMessage: LocaleMessage = { en: 'Failed to control the project', zh: '控制项目失败' }

/** Connects the runner frame to its embedding page. Messages from other origins are ignored. */
export function connectFrameBridge(
  self: Window,
  parentOrigin: string,
  handleCommand: (command: SpxRunnerCommand) => Promise<void>
) {
  const parent = self.parent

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
    postState(state: SpxRunnerState) {
      post({ type: 'state', state })
    },
    dispose() {
      self.removeEventListener('message', handleMessage)
    }
  }
}

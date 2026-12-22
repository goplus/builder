import type { LocaleMessage } from '@/utils/i18n'
import { Exception } from '@/utils/exception'
import {
  unwrapMessage,
  wrapMessage,
  type FrameMessage,
  type ParentMessage,
  type XBuilderRunnerCommand,
  type XBuilderRunnerError,
  type XBuilderRunnerState
} from './protocol'

export function toRunnerError(err: unknown, fallbackMessage: LocaleMessage): XBuilderRunnerError {
  const message = (err instanceof Exception ? err.userMessage : null) ?? fallbackMessage
  // Details may contain internal information such as signed URLs, while the parent can be any site.
  if (!import.meta.env.DEV) return { message, detail: null }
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
  handleCommand: (command: XBuilderRunnerCommand) => Promise<void>,
  handleControls: (visible: boolean) => void
) {
  const parent = self.parent

  function post(message: FrameMessage) {
    parent.postMessage(wrapMessage(message), parentOrigin)
  }

  async function handleMessage(e: MessageEvent) {
    if (e.source !== parent || e.origin !== parentOrigin) return
    const message = unwrapMessage<ParentMessage>(e.data)
    if (message == null) return
    if (message.type === 'controls') {
      handleControls(message.visible)
      return
    }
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
    postState(state: XBuilderRunnerState) {
      post({ type: 'state', state })
    },
    dispose() {
      self.removeEventListener('message', handleMessage)
    }
  }
}

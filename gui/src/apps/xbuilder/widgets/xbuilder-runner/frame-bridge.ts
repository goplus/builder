import type { LocaleMessage } from '@/utils/i18n'
import { Exception } from '@/utils/exception'
import {
  unwrapMessage,
  wrapMessage,
  type FrameMessage,
  type ParentMessage,
  type XBuilderRunnerError,
  type XBuilderRunnerIntent,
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

/** Connects the runner frame to its embedding page. Messages from other origins are ignored. */
export function connectFrameBridge(
  self: Window,
  parentOrigin: string,
  handleIntent: (intent: XBuilderRunnerIntent) => void,
  handleControls: (visible: boolean) => void
) {
  const parent = self.parent

  function post(message: FrameMessage) {
    parent.postMessage(wrapMessage(message), parentOrigin)
  }

  function handleMessage(e: MessageEvent) {
    if (e.source !== parent || e.origin !== parentOrigin) return
    const message = unwrapMessage<ParentMessage>(e.data)
    if (message == null) return
    switch (message.type) {
      case 'intent':
        handleIntent(message.intent)
        break
      case 'controls':
        handleControls(message.visible)
        break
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

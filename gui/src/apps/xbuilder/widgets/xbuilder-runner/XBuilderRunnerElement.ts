import {
  frameQuery,
  isSameState,
  unwrapMessage,
  wrapMessage,
  type FrameMessage,
  type ParentMessage,
  type XBuilderRunnerCommand,
  type XBuilderRunnerError,
  type XBuilderRunnerState
} from './protocol'

/** Features delegated to the runner frame. The frame delegates them further to its same-origin runner. */
const allowedFeatures = 'autoplay; fullscreen; gamepad; clipboard-write'
const readyTimeout = 30_000

export class XBuilderRunnerCommandError extends Error {
  constructor(public readonly error: XBuilderRunnerError) {
    super(error.message.en)
    this.name = 'XBuilderRunnerCommandError'
  }
}

function getDefaultFrameUrl() {
  // The frame page is served from the same origin as the widget script.
  return new URL(/* @vite-ignore */ '/widgets/xbuilder-runner-frame.html', import.meta.url)
}

type Pending = {
  resolve(): void
  reject(err: unknown): void
}

/** Connection to one runner frame. A new session is created when the project changes. */
class Session {
  readonly iframe: HTMLIFrameElement
  private readonly frameOrigin: string
  private readonly ready: Promise<void>
  private resolveReady!: () => void
  private rejectReady!: (err: unknown) => void
  private readonly readyTimer: ReturnType<typeof setTimeout>
  private readonly pending = new Map<number, Pending>()
  private nextId = 1
  private disposed = false

  constructor(
    frameUrl: URL,
    private readonly onState: (state: XBuilderRunnerState) => void
  ) {
    this.frameOrigin = frameUrl.origin
    this.ready = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve
      this.rejectReady = reject
    })
    // Avoid unhandled rejections when no command is waiting for the frame.
    this.ready.catch(() => {})
    this.readyTimer = setTimeout(() => {
      const error: XBuilderRunnerError = {
        message: { en: 'Failed to load the runner', zh: '加载运行器失败' },
        detail: `runner frame was not ready in ${readyTimeout}ms`
      }
      this.rejectReady(new XBuilderRunnerCommandError(error))
      this.onState({ type: 'failed', error })
    }, readyTimeout)

    window.addEventListener('message', this.handleMessage)
    this.iframe = document.createElement('iframe')
    this.iframe.allow = allowedFeatures
    this.iframe.title = 'XBuilder Runner'
    this.iframe.src = frameUrl.href
  }

  private handleMessage = (e: MessageEvent) => {
    if (e.source !== this.iframe.contentWindow || e.origin !== this.frameOrigin) return
    const message = unwrapMessage<FrameMessage>(e.data)
    if (message == null) return
    switch (message.type) {
      case 'ready':
        clearTimeout(this.readyTimer)
        this.resolveReady()
        break
      case 'state':
        this.onState(message.state)
        break
      case 'result': {
        const pending = this.pending.get(message.id)
        if (pending == null) return
        this.pending.delete(message.id)
        if (message.error == null) pending.resolve()
        else pending.reject(new XBuilderRunnerCommandError(message.error))
        break
      }
    }
  }

  private post(message: ParentMessage) {
    this.iframe.contentWindow?.postMessage(wrapMessage(message), this.frameOrigin)
  }

  async send(command: XBuilderRunnerCommand) {
    await this.ready
    if (this.disposed) throw new Error('xbuilder-runner session disposed')
    const id = this.nextId++
    return new Promise<void>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.post({ type: 'command', id, command })
    })
  }

  async setControls(visible: boolean) {
    await this.ready
    if (!this.disposed) this.post({ type: 'controls', visible })
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.readyTimer)
    window.removeEventListener('message', this.handleMessage)
    // Removing the iframe tears down the game it runs.
    this.iframe.remove()
    const err = new Error('xbuilder-runner session disposed')
    this.rejectReady(err)
    for (const pending of this.pending.values()) pending.reject(err)
    this.pending.clear()
  }
}

/**
 * `<xbuilder-runner owner="..." name="...">` runs a published XBuilder project.
 *
 * The project runs in a frame hosted on the XBuilder origin, so the element works on any page.
 * Use `run()`, `stop()` and `rerun()` to control playback, and listen to `statechange` events
 * (with `XBuilderRunnerState` as `detail`) to follow it. The event fires only when the state changes,
 * so read `state` for the current state, which starts as `loading`. Set the `controls` attribute to show
 * built-in playback controls.
 */
export class XBuilderRunnerElement extends HTMLElement {
  static observedAttributes = ['owner', 'name', 'controls']

  /** URL of the runner frame page. Overridable for testing. */
  static frameUrl: URL | null = null

  private session: Session | null = null
  private resetScheduled = false
  private _state: XBuilderRunnerState = { type: 'loading' }

  constructor() {
    super()
    const shadow = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = `
      :host { display: block; position: relative; aspect-ratio: 4 / 3; overflow: hidden; }
      iframe { display: block; width: 100%; height: 100%; border: 0; }
    `
    shadow.append(style)
  }

  get state(): XBuilderRunnerState {
    return this._state
  }

  run() {
    // Focus synchronously so it still counts as part of the caller's user gesture.
    this.session?.iframe.focus()
    return this.send('run')
  }

  stop() {
    return this.send('stop')
  }

  rerun() {
    this.session?.iframe.focus()
    return this.send('rerun')
  }

  connectedCallback() {
    this.reset()
  }

  disconnectedCallback() {
    this.session?.dispose()
    this.session = null
  }

  attributeChangedCallback(name: string) {
    if (name === 'controls') {
      this.session?.setControls(this.hasAttribute('controls')).catch(() => {})
      return
    }
    if (!this.isConnected || this.resetScheduled) return
    // Coalesce changes of `owner` and `name` made together.
    this.resetScheduled = true
    queueMicrotask(() => {
      this.resetScheduled = false
      if (this.isConnected) this.reset()
    })
  }

  private send(command: XBuilderRunnerCommand) {
    if (this.session == null) return Promise.reject(new Error('xbuilder-runner is not connected'))
    return this.session.send(command)
  }

  private setState(state: XBuilderRunnerState) {
    if (isSameState(this._state, state)) return
    this._state = state
    this.dispatchEvent(new CustomEvent('statechange', { detail: state }))
  }

  private reset() {
    const frameUrl = new URL(XBuilderRunnerElement.frameUrl ?? getDefaultFrameUrl())
    frameUrl.searchParams.set(frameQuery.owner, this.getAttribute('owner') ?? '')
    frameUrl.searchParams.set(frameQuery.name, this.getAttribute('name') ?? '')
    frameUrl.searchParams.set(frameQuery.parentOrigin, location.origin)
    // When markup is upgraded, both attribute changes and connection request a reset for the same project.
    if (this.session?.iframe.src === frameUrl.href) return

    this.session?.dispose()
    this.session = null

    this.setState({ type: 'loading' })
    const session = new Session(frameUrl, (state) => this.setState(state))
    this.session = session
    this.shadowRoot!.append(session.iframe)
    session.setControls(this.hasAttribute('controls')).catch(() => {})
  }
}

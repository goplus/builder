import {
  frameQuery,
  isSameState,
  unwrapMessage,
  wrapMessage,
  type FrameMessage,
  type ParentMessage,
  type XBuilderRunnerIntent,
  type XBuilderRunnerState
} from './protocol'

/** Features delegated to the runner frame. The frame delegates them further to its same-origin runner. */
const allowedFeatures = 'autoplay; fullscreen; gamepad; clipboard-write'
const readyTimeout = 30_000

function getDefaultFrameUrl() {
  // The frame page is served from the same origin as the widget script.
  return new URL(/* @vite-ignore */ '/widgets/xbuilder-runner-frame.html', import.meta.url)
}

type SessionHost = {
  getFrameUrl(): URL
  getIntent(): XBuilderRunnerIntent
  getControls(): boolean
  onState(state: XBuilderRunnerState): void
}

/** Connection to one runner frame. A new session is created when the project changes. */
class Session {
  readonly iframe = document.createElement('iframe')
  private readonly frameOrigin: string
  private readonly readyTimer: ReturnType<typeof setTimeout>
  private ready = false
  private disposed = false

  constructor(private readonly host: SessionHost) {
    this.frameOrigin = host.getFrameUrl().origin
    this.readyTimer = setTimeout(() => {
      host.onState({
        type: 'failed',
        error: {
          message: { en: 'Failed to load the runner', zh: '加载运行器失败' },
          detail: `runner frame was not ready in ${readyTimeout}ms`
        }
      })
    }, readyTimeout)
    window.addEventListener('message', this.handleMessage)
    this.iframe.allow = allowedFeatures
    this.iframe.title = 'XBuilder Runner'
    // Load later, so changes of `owner` and `name` made together load one frame, the last one.
    queueMicrotask(() => {
      if (!this.disposed) this.iframe.src = host.getFrameUrl().href
    })
  }

  private handleMessage = (e: MessageEvent) => {
    if (e.source !== this.iframe.contentWindow || e.origin !== this.frameOrigin) return
    const message = unwrapMessage<FrameMessage>(e.data)
    if (message == null) return
    switch (message.type) {
      case 'ready':
        this.ready = true
        clearTimeout(this.readyTimer)
        this.post({ type: 'controls', visible: this.host.getControls() })
        this.post({ type: 'intent', intent: this.host.getIntent() })
        break
      case 'state':
        this.host.onState(message.state)
        break
    }
  }

  /** Posts the message if the frame is ready. Otherwise the frame gets the latest values once it is ready. */
  post(message: ParentMessage) {
    if (this.ready && !this.disposed) this.iframe.contentWindow?.postMessage(wrapMessage(message), this.frameOrigin)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.readyTimer)
    window.removeEventListener('message', this.handleMessage)
    // Removing the iframe tears down the game it runs.
    this.iframe.remove()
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
  private _state: XBuilderRunnerState = { type: 'loading' }
  private intent: XBuilderRunnerIntent = { playing: false, restart: 0 }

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

  /** Runs the game, unless it is running. If the project is loading, it runs once loaded. */
  run() {
    this.request({ ...this.intent, playing: true })
  }

  stop() {
    this.request({ ...this.intent, playing: false })
  }

  /** Runs the game from the start, stopping it first if it is running. */
  rerun() {
    this.request({ playing: true, restart: this.intent.restart + 1 })
  }

  connectedCallback() {
    this.reset()
  }

  disconnectedCallback() {
    this.session?.dispose()
    this.session = null
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null) {
    if (oldValue === newValue) return
    if (name === 'controls') {
      this.session?.post({ type: 'controls', visible: newValue != null })
      return
    }
    // Another project starts stopped, unless a run is requested after the change.
    this.intent = { ...this.intent, playing: false }
    if (this.isConnected) this.reset()
  }

  private request(intent: XBuilderRunnerIntent) {
    this.intent = intent
    // Focus synchronously so it still counts as part of the caller's user gesture.
    if (intent.playing) this.session?.iframe.focus()
    this.session?.post({ type: 'intent', intent })
  }

  private setState(state: XBuilderRunnerState) {
    if (isSameState(this._state, state)) return
    this._state = state
    this.dispatchEvent(new CustomEvent('statechange', { detail: state }))
  }

  private getFrameUrl() {
    const frameUrl = new URL(XBuilderRunnerElement.frameUrl ?? getDefaultFrameUrl())
    frameUrl.searchParams.set(frameQuery.owner, this.getAttribute('owner') ?? '')
    frameUrl.searchParams.set(frameQuery.name, this.getAttribute('name') ?? '')
    frameUrl.searchParams.set(frameQuery.parentOrigin, location.origin)
    return frameUrl
  }

  private reset() {
    this.session?.dispose()
    this.setState({ type: 'loading' })
    const session = new Session({
      getFrameUrl: () => this.getFrameUrl(),
      getIntent: () => this.intent,
      getControls: () => this.hasAttribute('controls'),
      onState: (state) => this.setState(state)
    })
    this.session = session
    this.shadowRoot!.append(session.iframe)
  }
}

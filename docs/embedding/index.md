# Embedding XBuilder

XBuilder provides web components that other sites can use to embed XBuilder content in their pages.

## XBuilder Runner

`<xbuilder-runner>` runs a published XBuilder project on any web page.

```html
<script type="module" src="https://xbuilder.com/widgets/xbuilder-runner.js"></script>

<xbuilder-runner owner="alice" name="my-game" controls></xbuilder-runner>
```

Load the script from the XBuilder site that hosts the project: `https://xbuilder.com`, or `https://x.qiniu.com` for the mainland China site. The project must be published on that site.

### Attributes

- `owner`, `name`: the project to run. Changing them switches to the new project and stops the previous one.
- `controls`: shows built-in Run and Stop buttons. Without it, the page controls playback with the methods below.

### Methods

- `run()`: runs the game, unless it is already running.
- `stop()`: stops the game.
- `rerun()`: runs the game from the start, stopping it first if it is running.

The methods return nothing; follow the result through the state below. They tell the runner what the page wants, and the runner follows the last call: calls made while the project loads take effect once it is loaded, so `run()` followed by `stop()` leaves the game stopped. Changing `owner` or `name` stops the game, but a `run()` right after the change runs the new project once it loads.

To keep keyboard input and audio working, call `run()` and `rerun()` from a user action such as a click.

### State

The `state` property holds the current state, and a `statechange` event with the new state as `detail` fires whenever it changes:

| `type`     | Meaning                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| `loading`  | The project is loading. This is the initial state.                                                          |
| `idle`     | Ready to run.                                                                                               |
| `starting` | The game is starting. `progress` is a number from 0 to 1.                                                   |
| `running`  | The game is running.                                                                                        |
| `exited`   | The game exited by itself.                                                                                  |
| `failed`   | Loading or running failed. `error.message` holds a message for users in English and Chinese (`{ en, zh }`). |

```js
const runner = document.querySelector('xbuilder-runner')
runner.addEventListener('statechange', (e) => {
  if (e.detail.type === 'failed') alert(e.detail.error.message.en)
})
button.addEventListener('click', () => runner.run())
```

### Appearance and page requirements

- The element is a block with a 4:3 aspect ratio and no border. Style its size and frame with CSS.
- The project runs in an iframe from the XBuilder site. Pages with a Content Security Policy need to allow that site in `frame-src`. Pages that enable cross-origin isolation (COEP) can embed it as well.

## Other components

Components whose names start with `unstable-`, such as `<unstable-xgo-code-editor>`, are experimental and may change without notice.

# UI Library for XBuilder

## Overlays

An **overlay** displays content above the surrounding UI. Choose a component by the interaction it offers.

| Interaction                                                                      | Component or API                                                           |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Block interaction with the underlying view until a task finishes or is dismissed | `UIModalDialog` for a centered surface or `UIModalDrawer` for a side panel |
| Show content anchored to a trigger or position                                   | A popup such as `UIDropdown` or `UITooltip`                                |
| Show transient feedback without interrupting the task                            | `useMessage()` inside `UIMessageProvider`                                  |

### Naming a component or API

- **Modal** describes the interaction shared by dialogs and drawers. Use `Modal` for their shared APIs (`useModal()`, `ModalOptions`), controls (`UIModalClose`, `UIModalMask`) and behavior (`useModalAutoFocus`, `useModalEscape`). Keep surface-specific types with their component, such as `ModalDialogSize` and `ModalDrawerSize`.
- **Dialog** and **Drawer** describe the surface. For a specialized component in this library, put its purpose before the surface name. For example, `UIFormDialog` wraps `UIModalDialog` with a title bar and padded body suitable for forms. It leaves validation and submission to the caller. `UISearchableDialog` renders the `input` slot for a search field between the title and the close button in the header.
- **Message** alone means transient feedback. `UIMessageDialog` is a modal dialog with a status icon, title and content. `UIConfirmDialog` adds confirmation actions to that layout. Use `useConfirmDialog()` when cancellation should reject the promise or `useConfirmDialogWithResult()` for a boolean result.
- Use **Overlay** for APIs shared across categories, such as the overlay container and `OverlayStack`. Use **Popup** for trigger or positioning behavior specific to popups.

### Mounting and interaction order

`UIConfigProvider` provides a root element, mounting targets and an [overlay stack](./utils/overlay-stack.ts) per UI root. `UIModalProvider` manages programmatic dialog and drawer instances, promises and events for `useModal()`. Nested `UIModalProvider` instances render programmatic modals in the nearest scope where `useModal()` was called. Unmounting the scope cancels its pending modals and rejects later invocations. All scopes under one root share `useModalEvents()`. Declarative dialogs and drawers can use the targets from `UIConfigProvider` directly. `UIMessageProvider` manages message instances and timers.

| Concern           | How it works                                                                                                                                                                                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mounting          | `provideOverlayContainer()` sets the target for all overlays. `providePopupContainer()` overrides only popups. For popups, the nearest provider of either kind wins.                                                                                                                                        |
| Interaction order | Popup and modal surfaces call `useOverlayRegistration()` once. Wrappers such as `UIFormDialog` reuse the underlying surface’s registration. Among open entries, the most recently registered one is topmost. Use `isTopmost` to coordinate interactions such as Escape. The stack does not set CSS z-index. |
| Event targets     | Bind the registration’s `rootAttrs` to the content surface. `isInOverlay(event.target)` checks for the nearest `data-ui-overlay-root` marker, including on the target itself. Triggers and backdrops do not receive the content marker.                                                                     |

Dialogs, drawers and messages use `useOverlayContainer()`. Popups use `usePopupContainer()`. For example, a dialog provides its own surface as the popup target. If a component inside the dialog calls `provideOverlayContainer()`, its descendants use the new target for popups, dialogs, drawers and messages unless a closer provider overrides it.

For `useModal()` and `useMessage()`, the location of `UIModalProvider` and `UIMessageProvider` determines which container applies. For example, if `UIMessageProvider` sits outside the nested subtree, calling `useMessage()` inside that subtree still displays messages in the outer container.

During native fullscreen, `provideOverlayContainer()` and `providePopupContainer()` redirect overlays to the fullscreen element if it is an HTML element inside the provided container. An iframe cannot host visible overlays, so providers keep the original target in that case. Containers inside the fullscreen element or in unrelated subtrees keep their local targets.

Transient messages share the overlay mounting target but have no stack entry or overlay marker of their own.

## Development

- Name component with prefix `UI`, e.g. `UIButton`

- Define simple & independent API for each component

  - The less customizability, the better
  - Prefer implementations without 3rd-party UI-library dependencies
  - If a component still needs an internal bridge to a 3rd-party tool, do not expose that tool's APIs or implementation details

- Provide each design token with two ways:

  1. Javascript values with context API
  2. CSS variables with prefix `--ui-`, e.g. `--ui-primary-color`

- Styling conventions

  - Prefer Tailwind utilities for local structure, layout, and surface styling
  - Local authored style blocks in the UI package use plain CSS; do not reintroduce SCSS
  - Keep complex selectors, animations, third-party/global overrides, and other readability-sensitive rules in plain CSS
  - The global CSS layer order is `theme, base, components, utilities` and is declared in the app HTML entries under `gui/src/apps/*/index.html`

- Root class handling

  - Current cases mainly fall into two buckets: DOM-root components with merged utilities and single-root semantic wrappers that rely on inherited classes
  - If the root is a normal DOM element and the component already owns root utility classes, prefer an explicit `class?: ClassValue` prop and merge it with `cn(..., props.class)` so external root classes participate in `tailwind-merge`
  - `UIModalDialog` and `UIModalDrawer` forward external `class/style/data-*` to the surface element and handle backdrop interactions internally
  - If the component is a single-root wrapper whose styling still depends on semantic hook classes in `@layer components`, prefer Vue's default root attr/class/style inheritance unless explicit root attr control is needed
  - For all UI components, an external `class` can still be passed, but prefer explicit component props or a dedicated API extension for styling-critical behavior

## Usage

- Import from `@/components/ui`
- Prefer the component's explicit API over ad hoc external `class` overrides

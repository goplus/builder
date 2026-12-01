import type { Disposer, RuntimeOutput, SpxProject, UI } from "./base";

/** Route added to the existing Project Editor route space for Simple Mode. */
export type SimpleModeInEditorRoute = `/simple/sprites/${string}`;

export type RuntimeLocation = {
  textDocument: { uri: string };
  /** Line number, starting from 1. */
  line: number;
};

/** Existing runtime owned by `EditorState`. */
export interface Runtime {
  /** Active SPX source lines reported by the runtime. */
  readonly locations: readonly RuntimeLocation[];
  /** Latest 500 outputs for UI rendering, updated on snapshot changes. */
  readonly outputSnapshot: readonly RuntimeOutput[];
  /**
   * Emitted once per run or rerun, right before the project's code starts, so
   * before any of that run's output or exit; runtime state is still initializing
   * then. A run that fails or is stopped before that point emits no start, and
   * one that fails or is stopped after it keeps the start it emitted. UI state
   * restoration does not emit a start, and subscribing does not replay an
   * already-running state.
   */
  on(event: "didStart", listener: () => void): Disposer;
  /** Every new output, synchronously in append order, including errors. */
  on(event: "didAppendOutput", listener: (output: RuntimeOutput) => void): Disposer;
  /** Batched UI snapshot changes; clearing updates it immediately without appending. */
  on(event: "didChangeOutputSnapshot", listener: () => void): Disposer;
  on(event: "didChangeLocations", listener: () => void): Disposer;
  on(event: "didExit", listener: (code: number) => void): Disposer;
}

/** Existing Editor State, extended to recognize Simple Mode routes. */
export interface EditorState {
  readonly project: SpxProject;
  readonly runtime: Runtime;
  dispose(): void;
}

/** Existing Editor Context shape; other editor services remain independently provided. */
export type SpxProjectEditorContext = {
  project: SpxProject;
  state: EditorState;
};

/** Relevant API of the existing generic `CodeEditor` class. */
export interface CodeEditor {
  /** Existing workspace formatter. */
  formatWorkspace(): Promise<void>;
  /** Existing workspace diagnostics API. */
  diagnosticWorkspace(signal?: AbortSignal): Promise<unknown>;
  /** Accesses the currently attached Code Editor UI for UI-specific operations. */
  getAttachedUI(): {
    activeTextDocument: { getValue(): string } | null;
    insertInlineText(text: string): Promise<void>;
    /** Reveal deferred Simple Mode diagnostics before checking or running code. */
    revealDiagnostics(): void;
  } | null;
}

export type StageViewerProps = {
  /** Whether the Ruler overlay is enabled. */
  rulerEnabled: boolean;
};

export type StageViewerEmits = {
  /** Emitted when the learner clicks a revealed sprite name. */
  spriteNameClick: [spriteName: string];
};

/**
 * Existing SPX Project Editor. It consumes Editor Context from
 * `EditorContextProvider` and handles Simple Mode composition internally.
 */
export declare function ProjectEditor(): UI;

/** Stage Viewer component contract extended for Tutorial-controlled UI. */
export declare function StageViewer(props: StageViewerProps): UI;

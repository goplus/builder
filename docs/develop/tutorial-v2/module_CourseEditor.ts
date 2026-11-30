import type { UI } from "./base";

export type CourseEditorProps = {
  owner: string;
  name: string;
  seriesID?: string;
};

/**
 * Opens the course project addressed by the editor route and saves through Project APIs.
 * An optional series provides navigation between its members during editing and preview.
 * Tutorial-program diagnostics, completion, hover, formatting and symbol rename are provided by a Language Server
 * owned by the entire Course Editor session and available across its authoring views.
 * It reads the current in-memory program, including unsaved edits, undo and redo.
 * The authoring language-server workspace is isolated from the embedded SPX editor and learner Preview.
 */
export declare function CourseEditor(props: CourseEditorProps): UI;

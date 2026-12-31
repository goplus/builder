import { toValue, type WatchSource } from 'vue'
import type { Course } from '@/apis/course'
import type { CloudRecord } from '@/models/common/cloud/storage'
import type { IProject } from '@/models/project'
import type { IEditing } from '../editing'
import { EditorState } from '../editor-state'

export class LessonEditorState<P extends IProject = IProject> extends EditorState<P> {
  constructor(
    project: P,
    editing: IEditing,
    readonly cloudRecord: CloudRecord,
    private readonly courseSource: WatchSource<Course | null>
  ) {
    super(project, editing)
  }

  /** The course this lesson is opened from, or null when editing it independently. */
  get course() {
    return toValue(this.courseSource)
  }
}

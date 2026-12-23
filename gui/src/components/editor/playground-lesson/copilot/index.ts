import { onScopeDispose, toValue, watch, type WatchSource } from 'vue'
import { Disposable } from '@/utils/disposable'
import { useCopilot } from '@/components/copilot/context'
import type { ICopilotContextProvider } from '@/components/copilot/copilot'
import { skillTutorialLesson } from '@/components/copilot/skills/built-in'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { OpenView } from '../lesson-views'

/**
 * How many characters of the lesson program are passed as context. A lesson program is short by nature, so this
 * only guards against a pathological one crowding out the rest of the context.
 */
const programMaxLength = 20000

/**
 * Silence a provider while the lesson is being previewed. The Lesson Editor stays mounted through a preview, but
 * the Copilot there belongs to the learner's session, which must see what a learner would and nothing of the author's.
 */
function whileAuthoring(isAuthoring: WatchSource<boolean>, provider: ICopilotContextProvider): ICopilotContextProvider {
  return {
    provideContext: () => (toValue(isAuthoring) ? provider.provideContext?.() ?? '' : ''),
    providePreloadSkills: () => (toValue(isAuthoring) ? provider.providePreloadSkills?.() ?? [] : [])
  }
}

class LessonContextProvider implements ICopilotContextProvider {
  constructor(private project: WatchSource<PlaygroundLessonProject>) {}

  provideContext(): string {
    const project = toValue(this.project)
    const config = project.config
    const videos = project.videos.length === 0 ? 'None' : project.videos.map((video) => video.name).join(', ')
    const copilotContext = config.copilotContext.trim()
    return `# Current lesson
The user is authoring the Playground Lesson "${project.metadata.displayName || project.name}" (lesson ${project.metadata.id}). \
They are the lesson author: the Lesson Editor edits the lesson itself, not a learner's attempt at it.
Embedded project: type ${config.project.type}, root \`${config.project.root}\`.
Where the learner's editor opens when the lesson starts: ${config.inEditorPath === '' ? 'not set' : `\`${config.inEditorPath}\``}.
Instructions this lesson gives the learner's own Copilot: ${copilotContext === '' ? 'none yet' : JSON.stringify(copilotContext)}.
Videos the lesson program can play by name: ${videos}.`
  }
}

/** The lesson program is what the author actually writes, so it is given in full rather than sampled around a cursor. */
class LessonProgramContextProvider implements ICopilotContextProvider {
  constructor(private project: WatchSource<PlaygroundLessonProject>) {}

  provideContext(): string {
    const code = toValue(this.project).lessonCode
    if (code.trim() === '')
      return `# Lesson program
The lesson program (\`main_lesson.gox\`) is still empty.`
    const shown = code.length > programMaxLength ? code.slice(0, programMaxLength) : code
    const note = shown.length < code.length ? ` (first ${programMaxLength} characters of ${code.length})` : ''
    return `# Lesson program
The lesson program (\`main_lesson.gox\`) as it stands now, including unsaved edits${note}:
${JSON.stringify(shown)}`
  }
}

class OpenViewContextProvider implements ICopilotContextProvider {
  constructor(private open: WatchSource<OpenView>) {}

  provideContext(): string {
    const open = toValue(this.open)
    switch (open.view) {
      case 'lesson':
        return `# Open view
The author is looking at the lesson settings.`
      case 'project':
        return `# Open view
The author is working inside the embedded project, which the learner will edit during the lesson.`
      case 'videos':
        return `# Open view
The author is looking at the lesson's videos, which the lesson program plays by name.`
      case 'images':
        return `# Open view
The author is looking at the lesson's pictures.`
      case 'program':
        return `# Open view
The author is editing the lesson program.`
    }
  }
}

/** Tell Copilot about the lesson being authored and preload the lesson-authoring skill, for the calling scope. */
export function useLessonEditorCopilot(
  project: WatchSource<PlaygroundLessonProject>,
  open: WatchSource<OpenView>,
  /** Providers are available while a lesson is loaded and being edited. */
  isAuthoring: WatchSource<boolean>
): void {
  const d = new Disposable()
  onScopeDispose(() => d.dispose())

  const copilot = useCopilot()
  // The authoring page stays mounted while the learner previews the lesson.
  watch(
    () => (toValue(isAuthoring) ? toValue(project) : null),
    (owner, _, onCleanup) => {
      if (owner != null) onCleanup(() => copilot.currentSession?.abortCurrentRound())
    },
    { immediate: true, flush: 'sync' }
  )

  for (const provider of [
    new LessonContextProvider(project),
    new LessonProgramContextProvider(project),
    new OpenViewContextProvider(open),
    { providePreloadSkills: () => [skillTutorialLesson] }
  ]) {
    d.addDisposer(copilot.registerContextProvider(whileAuthoring(isAuthoring, provider)))
  }
}

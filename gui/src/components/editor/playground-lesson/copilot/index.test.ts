import { effectScope, ref, shallowRef, toValue, type WatchSource } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { FS } from '@/models/common/fs'

import { fromConfig, fromText, type Files } from '@/models/common/file'
import { mainLessonFilePath, PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { ICopilotContextProvider } from '@/components/copilot/copilot'
import { skillTutorialLesson } from '@/components/copilot/skills/built-in'
import type { OpenView } from '../lesson-views'
import { useLessonEditorCopilot } from '.'

// The registered providers, captured from the fake Copilot the composable injects.
const { providers } = vi.hoisted(() => ({ providers: [] as ICopilotContextProvider[] }))

vi.mock('@/components/copilot/context', () => ({
  useCopilot: () => ({
    registerContextProvider(provider: ICopilotContextProvider) {
      providers.push(provider)
      return () => {
        const index = providers.indexOf(provider)
        if (index !== -1) providers.splice(index, 1)
      }
    }
  })
}))

function makeFiles(): Files {
  return {
    'index.json': fromConfig('index.json', {
      project: { type: 'spx', root: 'project' },
      inEditorPath: '/sprites/Lita/code',
      copilotContext: 'Help the learner find stepTo.'
    }),
    [mainLessonFilePath]: fromText(mainLessonFilePath, 'onStart => {\n\tshowVideo "step-to"\n}'),
    'project/assets/index.json': fromConfig('index.json', {}),
    'assets/videos/step-to/index.json': fromConfig('index.json', { path: 'step-to.mp4', builder_id: 'video-id' }),
    'assets/videos/step-to/step-to.mp4': fromText('step-to.mp4', 'video'),
    'notes.md': fromText('notes.md', '# notes')
  }
}

async function loadProject() {
  const project = new PlaygroundLessonProject(new FS())
  await project.load({ metadata: project.export().metadata, files: makeFiles() })
  project.setDisplayName('Move Lita to Mushroom')
  return project
}

/** Everything the registered providers would put into one round's context. */
function currentContext() {
  return providers
    .map((provider) => provider.provideContext?.() ?? '')
    .filter((context) => context !== '')
    .join('\n\n')
}

function preloadedSkills() {
  return providers.flatMap((provider) => provider.providePreloadSkills?.() ?? [])
}

/** Run the composable in its own scope, as a mounted component would. */
function runInScope(
  project: PlaygroundLessonProject,
  open: WatchSource<OpenView>,
  isPreviewing: WatchSource<boolean> = () => false
) {
  const scope = effectScope()
  scope.run(() =>
    useLessonEditorCopilot(
      () => '2337',
      shallowRef(project),
      open,
      () => !toValue(isPreviewing)
    )
  )
  return scope
}

describe('useLessonEditorCopilot', () => {
  it('tells the assistant which lesson this is, what its program says and what is open', async () => {
    const project = await loadProject()
    const scope = runInScope(project, () => ({ view: 'program' }))

    const context = currentContext()
    expect(context).toContain('Move Lita to Mushroom')
    expect(context).toContain('/sprites/Lita/code')
    expect(context).toContain('Help the learner find stepTo.')
    // Videos are listed by the name the lesson program plays them by, not by path.
    expect(context).toContain('Videos the lesson program can play by name: step-to.')
    expect(context).not.toContain('assets/videos/step-to')
    expect(context).toContain('showVideo')
    expect(context).toContain('The author is editing the lesson program.')

    scope.stop()
  })

  it('follows the working copy rather than a snapshot taken at registration', async () => {
    const project = await loadProject()
    const scope = runInScope(project, () => ({ view: 'lesson' }))

    expect(currentContext()).toContain('looking at the lesson settings')

    project.setLessonCode('onStart => {\n\tshowMessage "Rewritten."\n}')
    project.setConfig({ inEditorPath: '/stage/code' })

    const context = currentContext()
    expect(context).toContain('Rewritten.')
    expect(context).toContain('/stage/code')

    scope.stop()
  })

  it('starts the assistant with the lesson-authoring skill', async () => {
    const project = await loadProject()
    const scope = runInScope(project, () => ({ view: 'lesson' }))

    expect(preloadedSkills()).toEqual([skillTutorialLesson])

    scope.stop()
  })

  it('takes its context away when the editor goes', async () => {
    const project = await loadProject()
    const scope = runInScope(project, () => ({ view: 'lesson' }))
    expect(providers.length).toBeGreaterThan(0)

    scope.stop()

    expect(providers).toEqual([])
  })

  it('says nothing while the lesson is being previewed', async () => {
    const project = await loadProject()
    const previewing = ref(true)
    const scope = runInScope(project, shallowRef<OpenView>({ view: 'lesson' }), previewing)

    expect(currentContext()).toBe('')
    expect(preloadedSkills()).toEqual([])

    // Leaving the preview brings the author's context back, without re-registering anything.
    previewing.value = false
    expect(currentContext()).toContain('Move Lita to Mushroom')
    expect(preloadedSkills()).toEqual([skillTutorialLesson])

    scope.stop()
  })
})

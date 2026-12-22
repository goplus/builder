import { fromConfig, fromText, prefixFiles, type Files } from '@/models/common/file'
import {
  configFilePath,
  mainLessonFilePath,
  type PlaygroundLessonProjectConfig
} from '@/models/playground-lesson/project'

/** Directory the embedded project starts in; the author can move it by editing the configuration. */
const starterProjectRoot = 'project'

// Uses only calls every host implements, so a new lesson's first Preview works. Left in English, like the lesson
// format's other examples; the author rewrites these lines in their lesson's language.
const starterProgram = `// This program runs while the learner works. Replace the messages with your own.
onStart => {
	showMessage "Tell the learner what to do here."
}

// The learner's project can print a marker this lesson recognizes, for example \`print "done"\`. Use print:
// println ends the log with a line break, and the comparison below would not match.
Editor.Runtime.onLog log => {
	if log == "done" {
		completeWith "Well done!"
	}
}
`

/**
 * Build the files a new Playground Lesson starts with. A lesson cannot start empty: the Lesson Editor needs the
 * configuration to find the embedded project, the learner needs a project to work in, and Preview needs a program.
 */
export function createStarterLessonFiles(
  /** The embedded project's files, keyed by path relative to the project root. */
  projectFiles: Files
): Files {
  const config: PlaygroundLessonProjectConfig = {
    project: { type: 'spx', root: starterProjectRoot },
    // Left empty: the learner's editor opens wherever it would by default until the author picks a path.
    inEditorPath: '',
    copilotContext: ''
  }
  return {
    [configFilePath]: fromConfig(configFilePath, config),
    [mainLessonFilePath]: fromText(mainLessonFilePath, starterProgram),
    ...prefixFiles(projectFiles, starterProjectRoot)
  }
}

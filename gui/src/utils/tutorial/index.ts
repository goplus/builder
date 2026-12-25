import { mapKeys } from 'lodash'

/** Name of the lesson-authoring skill, as declared in its `SKILL.md` frontmatter. */
export const tutorialLessonSkillName = 'tutorial-lesson'

const skillFiles = import.meta.glob<string>('./**/*.md', {
  // Vite's glob base takes a directory path, so use the installed package directory.
  base: '/node_modules/@xbuilder/tutorial/skills/tutorial-lesson',
  eager: true,
  query: '?raw',
  import: 'default'
})

/** Get bundled lesson-authoring skill files. */
export function getTutorialLessonSkillFiles(): Record<string, string> {
  return mapKeys(skillFiles, (_, path) => path.slice('./'.length))
}

import { mapKeys } from 'lodash'

/** Name of the course-authoring skill, as declared in its `SKILL.md` frontmatter. */
export const tutorialCourseSkillName = 'tutorial-course'

const skillFiles = import.meta.glob<string>('./**/*.md', {
  // Vite's glob base takes a directory path, so use the installed package directory.
  base: '/node_modules/@xbuilder/tutorial/skills/tutorial-course',
  eager: true,
  query: '?raw',
  import: 'default'
})

/** Get bundled course-authoring skill files. */
export function getTutorialCourseSkillFiles(): Record<string, string> {
  return mapKeys(skillFiles, (_, path) => path.slice('./'.length))
}

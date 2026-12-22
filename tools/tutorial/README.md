# Tutorial Class Framework

`tools/tutorial` is the class framework for Playground Lessons. A Playground Lesson is an XGo program, `main_lesson.gox`,
that runs next to an embedded SPX project. It tells the learner what to do, watches what they do in the editor, and
decides when the goal is reached. The framework turns these calls into capabilities of the host, the Tutorial module in
gui, and delivers host events back to the lesson's callbacks. It runs on the framework-neutral
[XGo Executor](../xgoexec/).

## For lesson authors

The guide for lesson authors is kept as a skill in [`skills/tutorial-lesson`](./skills/tutorial-lesson/), so that
people and the Lesson Editor's assistant read the same text. The GUI bundles its Markdown files from `@xbuilder/tutorial`.
See [updating local tool packages](../../gui/README.md#update-local-tool-packages) to preview changes in the Lesson Editor.

- [`SKILL.md`](./skills/tutorial-lesson/SKILL.md): what a lesson is made of, how its program drives the learner's
  session, and how to work on a lesson in the Lesson Editor.
- [`references/lesson-program.md`](./skills/tutorial-lesson/references/lesson-program.md): the lesson program, from a
  first lesson to the execution model, run groups, the API reference and what happens when a call fails.
- [`references/lesson-format.md`](./skills/tutorial-lesson/references/lesson-format.md): the files a lesson is made of
  and its settings.

The contracts remain the source of truth:
[`tutorial-class-framework.go`](../../docs/develop/tutorial-v2/tutorial-class-framework.go) for the author-facing API and
[`module_TutorialFramework.ts`](../../docs/develop/tutorial-v2/module_TutorialFramework.ts) for the host side. Where the
guide and a contract disagree, the contract wins and the guide is out of date.

## Changing the framework

Read [AGENTS.md](./AGENTS.md) first. It lists the scheduler rules, how to classify a new capability, the two-sided wire
contract with `client.ts`, and the qexp export that `tools/xgoexec-bundle` regenerates after the exported API changes.
Update the contracts in `docs/develop/tutorial-v2` together with the code.

---
name: tutorial-lesson
description: Guidelines for authoring a Playground Lesson in XBuilder's Lesson Editor, covering what a lesson is made of, how its program drives the learner's session, and how the editor saves it. Use this skill when the task is about writing or changing a lesson, its program, its resources or its settings.
---

# Authoring a Playground Lesson

A Playground Lesson teaches by letting the learner work in a real XBuilder project while a Lesson program watches
and guides them. The author writes that program; the learner never sees it.

A lesson is made of four things:

- **The lesson program** (`main_lesson.gox`), written in XGo against the Tutorial Class Framework. It reacts to
  what the learner does, shows guidance, and decides when the lesson is complete.
- **The embedded project**, an ordinary SPX project the learner edits during the lesson. It is the starting point
  they are given, not a solution.
- **Lesson resources**, currently videos, addressed by the program by name.
- **The lesson settings**, which say where the learner's editor opens and what the learner-facing Copilot should
  know about this lesson.

Read `references/lesson-program.md` before writing or changing program code: it has the API surface, the
execution model and the XGo details that decide whether a program compiles. Read `references/lesson-format.md`
when the question is about files, resources, settings or saving.

## How a lesson runs

The program starts when the learner starts the lesson. Everything it does is a reaction: to the lesson starting,
to the project runtime logging something, to the learner completing a round with Copilot. There is no polling and
no main loop.

A typical lesson has the same three parts:

1. **Set the stage.** In `onStart`, choose the APIs offered by editor assistance (`Editor.CodeEditor.filterAPIs`),
   state the task (`showPrelude`), and show them how if they need it (`showVideo`, `Spotlight.reveal`).
2. **Wait for evidence.** The project's own code prints something the lesson can recognise
   (`Editor.Runtime.onLog`), or the learner's code is read back (`Editor.Project.getCode`).
3. **Close the loop.** Judge the evidence, then `completeWith` a sentence of feedback.

Not every call the framework defines is wired into Preview yet, so a lesson that compiles may still stop at a
call the host does not implement. When a Preview run ends with "unsupported capability", that is this gap, not
the lesson's mistake; see goplus/builder#3419.

## Guidelines

- **Guide, do not solve.** The lesson exists so the learner writes the code. Show the shape of the answer, the
  API to use, or where to look. Never put the solution in a message.
- **Judge what the learner did, not what they typed.** Read the project (`Editor.Project.getCode`) or the
  runtime's output (`Editor.Runtime.onLog`) rather than guessing from the editor's state.
- **Mind how a signal is printed.** A log arrives as printed: `print "done"` delivers `"done"`, but
  `println "done"` delivers `"done\n"`, and `log == "done"` never matches it although nothing on screen shows why.
  Have the project print signals with `print` and compare them as they are; compare a `println` signal with its
  line break, `log == "done\n"`. See the Editor.Runtime section of `references/lesson-program.md`.
- **Name resources, not paths.** `showVideo "step-to"` addresses the video named `step-to`; the lesson never
  spells out where its file sits.
- **Keep messages short.** Every `showPrelude`, `showMessage` and `showVideo` blocks the learner until they
  dismiss it, so each one has to earn the interruption.
- **Prelude actions.** Intermediate pages use Next; the final page defaults to Start. An explicit
  `buttonText` overrides the final-page label. Messages and videos still default to Continue.
- **Say it in the learner's language.** The lesson's messages are written by the author, so they carry whatever
  language the lesson is written in; keep one language throughout a lesson.
- **One callback, one job.** Opening steps that must happen in order belong in a single `onStart`; independent
  reactions belong in their own callbacks.
- **Relate overlapping runs with a run group.** A callback that waits runs again for every trigger, so a judgement
  can still be waiting on Copilot when the next trigger arrives. Create a group at the top level,
  `judging := newRunGroup(CancelPreviousPolicy)`, filter the trigger, then put the work inside `judging.run => { ... }`;
  one group shared by several callbacks makes their judgements cancel each other. `QueuePolicy` queues hints,
  `SkipPolicy` ignores a signal that repeats every frame. See Run groups in `references/lesson-program.md`.
- **Plan for generation failing.** `Copilot.generateText` and `generateJSON` return an error when Copilot cannot
  answer. Give every call a fallback, such as `Copilot.generateText(prompt)?:"Well done!"`, so the learner keeps going.
- **Pause with `wait`, never block.** `wait 2` pauses one callback while the others keep running. `time.Sleep`,
  channel operations and long loops freeze the whole lesson instead, and a goroutine the lesson starts itself
  (`go`, `time.AfterFunc`) fails the program as soon as it uses the framework.

### Editor suggestions in the embedded project

Keep editor suggestions focused on the APIs and variables learners use in the exercise. For internal
scene state, assessment signals and helpers, put the case-sensitive `//xgols:notRecommended` on its own
line in the comment immediately above the declaration in the SPX project source.

```xgo
// Reports whether Lita has reached the goal.
//xgols:notRecommended
func isAtGoal(x float64) bool {
	return x >= 100
}
```

The directive affects proactive suggestions in completion, input helpers and property pickers. Explicit
uses still compile and retain help such as diagnostics, hover and go to definition. See the
[xgolsw directive reference](https://github.com/goplus/xgolsw/blob/93262916548a5751b808c8d80bc56aa71c240428/README.md#declaration-directives)
for declaration placement and scope.

## Working in the Lesson Editor

The activity bar along the left edge switches between the four parts of the lesson: the lesson itself (its
settings), the project, the videos and the program. Files are never shown by path. Opening the
project shows the full SPX editor; ask about that project with the spx-project skill instead of this one.

- **Adding a video**: the videos page has its own add button; the author only picks files. Each card's menu
  renames or deletes that video.
- **Settings**: the lesson page edits the initial editor path and the Copilot instructions. The title and the
  thumbnail are edited from the editor navbar.
- **Copilot instructions** (`copilotContext`) are for the _learner's_ Copilot during the lesson. They are not
  instructions for the assistant helping the author write the lesson.
- **Preview** runs the unsaved working copy through the real learner-side lifecycle. It is the only way to see
  what the program actually does.
- **Saving** writes the lesson content; it does not publish anything and does not touch the lesson's title.

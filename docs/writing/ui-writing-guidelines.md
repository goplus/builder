# XBuilder UI Writing Guidelines

[简体中文](./ui-writing-guidelines.zh.md) · [Shared writing principles](./principles.md)

Use these guidelines for all XBuilder interface text, including the editor, courses, and community pages.

## Product voice

XBuilder is a reliable creative partner and a teacher who guides learning. As a partner, it communicates as an equal, offers reliable support, and respects users’ ideas and choices. As a teacher, it explains problems, guides thinking, and leaves room for users to try on their own.

Keep the voice consistent. Adjust the tone and level of guidance to the situation.

## Four principles

- **Clear:** State the task, status, problem, or consequence in concrete terms. Remove repeated or irrelevant information.
- **Reliable:** State what you can verify. Don’t present assumptions as facts.
- **Respectful:** Leave decisions and choices to the user.
- **Useful:** Give users what they need for the task at hand. When guidance is needed, say what they can check or do next.

## Buttons and feedback

- **Buttons:** Label what this click does, not the end result of a later step. If a button is reused in different flows, use a label that's accurate in all of them. For example, use “Refine description” if clicking only rewrites the description, and “Add sound” rather than “Add to project” if it can add the sound to a preview.
- **Feedback:** Name the step that failed. If sound generation succeeded but adding the sound failed, don't say generation failed. Before a repeat action that clears or replaces earlier results, tell the user what will happen to those results. If the implementation doesn't distinguish between failure stages, flag that for review rather than guessing in the UI copy.

## Confirmation dialogs

- **Title:** State what the user needs to confirm.
- **Body:** Don’t repeat the title. Explain what will happen if the user continues. If they need to troubleshoot, tell them where to look.
- **Buttons:** Name what happens when the user selects each button.

## Examples

### Editor: Import a project file

| UI element | Before | After |
| --- | --- | --- |
| Title | 导入项目文件 / Import project file | Unchanged |
| Body | 当前项目中的内容将被导入项目文件的内容覆盖，确定继续吗？ / Existing content of current project will be replaced with imported content. Are you sure to continue? | 导入的文件内容将替换当前项目内容。 / Importing a file will replace the contents of the current project. |
| Primary button | 继续 / Continue | 选择文件 / Choose a file |
| Secondary button | 取消 / Cancel | Unchanged |

The primary button opens a file picker; it doesn’t import immediately. Name that action on the button. Explain in the body that importing replaces the current project’s contents, then let the user choose a file or cancel.

### Course: Feedback during Lesson 34

The squirrel has collected the mushrooms, but the learner’s code doesn’t yet check whether a mushroom is ripe before collecting it.

**Structure:** Current result → unmet lesson requirement (if any) → next step.

**Chinese:** 蘑菇收集到了。本课还需要用成熟判断控制收集。检查判断条件和收集动作。

**English example:** You collected the mushrooms. This lesson also asks you to use a ripeness check to control when the squirrel collects them. Check the condition and the collection action.

Start with the result the course verified, then explain what is still missing. Point learners to the relevant code without giving them the answer.

## Delivering copy drafts and reviews

When handing off copy drafts or itemized review findings, use one table row per UI string and display condition. Keep Chinese and English together.

- **Draft:** UI location | Display condition | Chinese copy | English copy | Open questions
- **Review:** UI location | Display condition | Current Chinese and English copy | Recommendation and rationale | Status

Verify behavior against the implementation. Put unverified behavior in **Open questions** or **Recommendation and rationale**, not in user-facing copy. Put recommendations to keep or change copy in **Recommendation and rationale**.

**Status** tracks the requester’s approval: use **Not reviewed (未审核)** by default and **Accepted (审核采纳)** only after they confirm.

If the request is only for a draft or review, leave product files unchanged unless the requester asks you to apply the copy.

## Punctuation

- When quoting a name, use “ ” in Chinese and straight double quotes in English. For example: `撤销“移动精灵”` / `Undo "Move sprite"`.
- End complete statements and instructions presented on their own with a period. Don’t add periods to short labels. For example: `请输入项目名。` / `Enter a project name.` and `删除` / `Delete`.
- Error messages that are combined with an action summary must work as part of the combined message. Omit terminal punctuation in these strings. In English, start a parenthetical reason lowercase unless it begins with a proper noun. For example: `Failed to load project (item not found)`.

## Menu Item Text Guidelines

**Add three periods (`...`)** when selecting the menu item requires the user to enter information, make a selection, or confirm before the action completes.

**Do not add trailing periods** when selecting the item immediately performs the action, navigates directly to another page, or only displays information.

Refs: [MS UX](https://learn.microsoft.com/en-us/windows/win32/uxguide/cmd-menus#using-ellipses), [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/menus#Labels)

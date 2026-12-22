import { describe, expect, it } from 'vitest'

import { getPlaygroundCopilotTopic } from './copilot-topic'

describe('getPlaygroundCopilotTopic', () => {
  it('introduces the Lesson, its two parties and the Lesson instructions', () => {
    const topic = getPlaygroundCopilotTopic({
      title: 'Build a game',
      copilotContext: '\n## Goal\nKeep replies short.\n'
    })

    expect(topic).toEqual({
      title: { en: 'Build a game', zh: 'Build a game' },
      description: `You are working inside a Playground Lesson: Build a game.

In a Playground Lesson, the learner is given a prepared project and a goal to reach by writing and running code. A lesson program runs alongside the project; the learner cannot see it. It shows the opening instructions, mid-lesson feedback, videos and the closing summary in pop-ups, may limit which APIs the API References panel lists, and decides when the lesson is complete.

You deal with two parties here. The learner is the XBuilder user, who talks with you in this conversation. The lesson program may send you one-off requests of its own, for example to assess the learner's code or to write feedback; your answer to such a request goes back to the lesson program, which decides what the learner sees.

The lesson author wrote the instructions below about how you help the learner in this conversation.

<lesson-instructions>
## Goal
Keep replies short.
</lesson-instructions>

The lesson instructions govern how you word your replies to the learner. They do not limit tool calls, which are not part of a reply. If a tool for reading code is available, use it to read any code you need before replying, even if the instructions ask for a short reply or a guiding question. Then write your reply as the lesson instructions require.`,
      reactToEvents: false,
      endable: true,
      codeHelperEnabled: false
    })
  })

  it('does not refer to Lesson instructions when the Lesson has none', () => {
    const { description } = getPlaygroundCopilotTopic({ title: 'Build a game', copilotContext: '  ' })

    expect(description).toContain('You deal with two parties here.')
    expect(description).not.toContain('lesson instructions')
    expect(description).not.toContain('lesson-instructions')
  })
})

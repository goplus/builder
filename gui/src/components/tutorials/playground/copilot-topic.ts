import type { Topic } from '@/components/copilot/copilot'

export type PlaygroundCopilotTopicOptions = {
  /** Lesson title. */
  title: string
  /** Instructions the Lesson author wrote for the learner's Copilot; may be empty. */
  copilotContext: string
}

function getDescription({ title, copilotContext }: PlaygroundCopilotTopicOptions) {
  const parts = [
    `You are working inside a Playground Lesson: ${title}.`,
    'In a Playground Lesson, the learner is given a prepared project and a goal to reach by writing and running code. A lesson program runs alongside the project; the learner cannot see it. It shows the opening instructions, mid-lesson feedback, videos and the closing summary in pop-ups, may limit which APIs the API References panel lists, and decides when the lesson is complete.',
    "You deal with two parties here. The learner is the XBuilder user, who talks with you in this conversation. The lesson program may send you one-off requests of its own, for example to assess the learner's code or to write feedback; your answer to such a request goes back to the lesson program, which decides what the learner sees."
  ]
  if (copilotContext !== '') {
    parts.push(
      'The lesson author wrote the instructions below about how you help the learner in this conversation.',
      `<lesson-instructions>
${copilotContext}
</lesson-instructions>`,
      'The lesson instructions govern how you word your replies to the learner. They do not limit tool calls, which are not part of a reply. If a tool for reading code is available, use it to read any code you need before replying, even if the instructions ask for a short reply or a guiding question. Then write your reply as the lesson instructions require.'
    )
  }
  return parts.join('\n\n')
}

export function getPlaygroundCopilotTopic(options: PlaygroundCopilotTopicOptions): Topic {
  return {
    title: { en: options.title, zh: options.title },
    description: getDescription({ ...options, copilotContext: options.copilotContext.trim() }),
    reactToEvents: false,
    endable: true,
    codeHelperEnabled: false
  }
}

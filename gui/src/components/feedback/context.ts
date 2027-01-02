import { z } from 'zod'

import type { Files } from '@/models/common/file'
import { RuntimeOutputKind } from '@/components/editor/game/editor-state/runtime'
import { DiagnosticSeverity } from '@/components/xgo-code-editor'
import { projectSnapshotUrlSchema } from './project-snapshot'

const feedbackSourceSchema = z.enum(['profileMenu', 'copilotReply', 'copilotQuotaExceeded'])

/** Feature and entry point from which the Feedback form was opened. */
export type FeedbackSource = z.infer<typeof feedbackSourceSchema>

const projectContextSchema = z.object({
  /** Project identifier in the form of `owner/name`, null for unsaved projects */
  identifier: z.string().nullable(),
  displayName: z.string()
})

const diagnosticContextSchema = z.object({
  file: z.string(),
  severity: z.nativeEnum(DiagnosticSeverity),
  line: z.number(),
  message: z.string()
})

const runtimeOutputContextSchema = z.object({
  time: z.string(),
  kind: z.nativeEnum(RuntimeOutputKind),
  file: z.string().nullable(),
  line: z.number().nullable(),
  message: z.string()
})

/**
 * Schema of the diagnostic information included with Feedback.
 * Context is stored as submitted, so readers should parse it with this schema.
 */
export const feedbackContextSchema = z.object({
  source: feedbackSourceSchema,
  page: z.object({
    path: z.string(),
    language: z.enum(['en', 'zh'])
  }),
  project: projectContextSchema.optional(),
  diagnostics: z.array(diagnosticContextSchema).optional(),
  runtimeOutputs: z.array(runtimeOutputContextSchema).optional(),
  projectSnapshotUrl: projectSnapshotUrlSchema.optional()
})

export type FeedbackContext = z.infer<typeof feedbackContextSchema>

const optionalContextKeys = ['project', 'diagnostics', 'runtimeOutputs', 'projectSnapshotUrl'] as const

/** Size of the JSON-encoded value in bytes */
export function getEncodedSize(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

/** Drops the largest optional items until the encoded Context fits within `maxSize`. */
export function fitContextSize(context: FeedbackContext, maxSize: number) {
  if (getEncodedSize(context) <= maxSize) return
  const items = optionalContextKeys
    .filter((key) => context[key] != null)
    .map((key) => ({ key, size: getEncodedSize(context[key]) }))
    .sort((a, b) => b.size - a.size)
  for (const { key } of items) {
    delete context[key]
    if (getEncodedSize(context) <= maxSize) return
  }
}

/**
 * Details supplied by the page to build FeedbackContext. Feedback adds the source and page
 * information and uploads any files as a project snapshot only on submission with sharing enabled.
 */
export type FeedbackContextInput = Omit<FeedbackContext, 'source' | 'page' | 'projectSnapshotUrl'> & {
  files?: Files
}

/** Captures page-specific details when the feedback form opens, or returns null if none are available. */
export interface FeedbackContextCollector {
  collect(): Promise<FeedbackContextInput | null>
}

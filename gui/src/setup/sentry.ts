import type { App as VueApp } from 'vue'
import type { Breadcrumb, Event, SpanJSON } from '@sentry/core'
import * as Sentry from '@sentry/vue'
import type { Router } from 'vue-router'

import { diagnosticPath } from '@/utils/diagnostics'
import { isCodeEditorOperation, isLSPOperation } from '@/utils/tracing'

const ignoreErrorTypes = [
  'AbortError',
  'Cancelled' // See `src/utils/exception` for details
]

function shouldIgnoreSentryException({ type = '', value: message = '' }: Sentry.Exception) {
  return ignoreErrorTypes.some((errorType) => type === errorType || message.includes(errorType + ':'))
}

function redactText(text: string) {
  return text
    .replace(/data:image\/[^\s"')]+/gi, '[resource]')
    .replace(/(?:https?:\/\/|\/(?:api|account|interactions|sign-in)(?=[/?#]))[^\s"')]+/gi, (url) => diagnosticPath(url))
    .replace(
      /(?:[?#&](?:interaction|requestURI|request_uri|state|code|error)=|urn:ietf:params:oauth:request_uri:)[^\s"')]+/gi,
      '[filtered]'
    )
}

// The browser SDK records URL parts and Vue route parameters separately from the span name.
function redactAttributes(data: Record<string, unknown>) {
  for (const [key, value] of Object.entries(data)) {
    if (
      /^(?:params\.|query\.|(?:url|http)\.(?:query|fragment))/.test(key) ||
      /^http\.(?:request|response)\.(?:header|body$)/.test(key)
    ) {
      delete data[key]
    } else if (typeof value === 'string' && /^(?:url|http\.url|url\.full|http\.referrer|url\.path)$/.test(key)) {
      data[key] = diagnosticPath(value)
    }
  }
}

function redactSpan(span: SpanJSON) {
  redactAttributes(span.data)
  if (span.description != null) span.description = redactText(span.description)
  return span
}

function pageRoute(url: string, router?: Router) {
  const path = diagnosticPath(url)
  if (router == null || !path.startsWith('/') || path.startsWith('/api/')) return path
  const { matched } = router.resolve(path)
  return matched[matched.length - 1]?.path ?? path
}

function redactBreadcrumb(crumb: Breadcrumb, router?: Router) {
  const { data } = crumb
  if (crumb.category === 'console') {
    // Keep ordinary diagnostic messages, not the underlying objects passed to console.
    delete crumb.data
  } else if (data != null && crumb.category === 'navigation') {
    const { from, to } = data
    crumb.data = {
      from: typeof from === 'string' ? pageRoute(from, router) : null,
      to: typeof to === 'string' ? pageRoute(to, router) : null
    }
  } else if (data != null && (crumb.type === 'http' || crumb.category === 'fetch' || crumb.category === 'xhr')) {
    const { url, method, status_code } = data
    crumb.data = { url: typeof url === 'string' ? diagnosticPath(url) : null, method, status_code }
  }
  if (crumb.message != null) crumb.message = redactText(crumb.message)
  return crumb
}

function frameURL(url: string) {
  // Preserve the script origin for source map lookups.
  return /^https?:\/\//i.test(url) ? diagnosticPath(url, { includeOrigin: true }) : redactText(url)
}

function redactEvent<T extends Event>(event: T, router?: Router): T {
  if (event.request != null) {
    const { url, method } = event.request
    event.request = { method, url: url == null ? undefined : pageRoute(url, router) }
  }
  if (event.transaction != null && /^(?:https?:\/\/|\/)/.test(event.transaction)) {
    event.transaction = pageRoute(event.transaction, router)
  }
  const data = event.contexts?.trace?.data
  if (data != null) redactAttributes(data)
  if (event.message != null) event.message = redactText(event.message)
  if (typeof event.extra?.ctx === 'string') event.extra.ctx = redactText(event.extra.ctx)
  for (const ex of event.exception?.values ?? []) {
    if (ex.value != null) ex.value = redactText(ex.value)
    for (const frame of ex.stacktrace?.frames ?? []) {
      if (frame.filename != null) frame.filename = frameURL(frame.filename)
      if (frame.abs_path != null) frame.abs_path = frameURL(frame.abs_path)
    }
  }
  return event
}

export type SentryConfig = {
  dsn: string
  tracesSampleRate: number
  lspSampleRate: number
  attachProps?: boolean
  captureConsole?: boolean
}

export function initSentry(app: VueApp<Element>, router: Router | undefined, config: SentryConfig) {
  if (process.env.NODE_ENV === 'development') return
  Sentry.init({
    app,
    attachProps: config.attachProps ?? true,
    dsn: config.dsn,
    integrations: [
      Sentry.browserTracingIntegration({
        router,
        routeLabel: 'path',
        beforeStartSpan(options) {
          if (options.attributes != null) redactAttributes(options.attributes)
          if (options.name.startsWith('/')) options.name = pageRoute(options.name, router)
          return options
        },
        shouldCreateSpanForRequest(url) {
          // We use data URLs for inlineable file, see details in `src/models/common/cloud.ts`.
          // Ignore them to avoid exceeding event size limits.
          if (url.startsWith('data:')) return false
          return true
        },
        finalTimeout: 30000, // Same as default, but make it explicit
        childSpanTimeout: 30000 // Keep child span timeout in sync with final timeout to maximize chance of collecting span data
      })
    ],
    environment: process.env.NODE_ENV,
    tracesSampler: (samplingContext) => {
      const { name, inheritOrSampleWith } = samplingContext
      if (isLSPOperation(name) || isCodeEditorOperation(name)) {
        return config.lspSampleRate
      }
      return inheritOrSampleWith(config.tracesSampleRate)
    },
    beforeBreadcrumb(crumb) {
      if (
        crumb.category === 'console' &&
        (config.captureConsole === false || router?.currentRoute.value.meta.isSignInCallback)
      ) {
        return null
      }
      return redactBreadcrumb(crumb, router)
    },
    beforeSendSpan: redactSpan,
    beforeSendTransaction: (event) => redactEvent(event, router),
    beforeSend(event) {
      if (event.level === 'error' && event.exception?.values != null && event.exception.values.length >= 1) {
        const filteredExceptions = event.exception.values.filter((ex) => !shouldIgnoreSentryException(ex))
        if (filteredExceptions.length === 0) return null
        event.exception.values = filteredExceptions
      }
      return redactEvent(event, router)
    }
  })
}

export type LocalTrial = { entrypoint: string; prompt: string; title: string }
const trialKey = 'local-guided-trial'
export const guidedLessonStorageKey = 'builder-guided-lesson-project'

export function isValidEntrypoint(value: string) {
  return (
    value.startsWith('/') &&
    URL.canParse(value, location.origin) &&
    new URL(value, location.origin).origin === location.origin
  )
}

export async function openLocalTrial(prepare: () => Promise<LocalTrial>) {
  // Open synchronously while the user's click still grants popup permission.
  const tab = window.open('about:blank', '_blank')
  if (!tab) throw new Error('Popup blocked')
  try {
    const trial = await prepare()
    if (!isValidEntrypoint(trial.entrypoint)) throw new Error('Invalid entrypoint')
    tab.opener = null
    tab.sessionStorage.removeItem(guidedLessonStorageKey)
    tab.sessionStorage.setItem(trialKey, JSON.stringify(trial))
    tab.location.replace('/')
  } catch (error) {
    tab.close()
    throw error
  }
}

export function takeLocalTrial(): LocalTrial | null {
  const data = sessionStorage.getItem(trialKey)
  if (!data) return null
  sessionStorage.removeItem(trialKey)
  return JSON.parse(data)
}

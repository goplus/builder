import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from '@/utils/i18n'
import { useSignedIn } from '@/stores/user'
import { readPreviewUser, savePreviewUser } from '../account/preview-user'
import { accountReview } from './env'

export const previewUser = ref(accountReview ? readPreviewUser() : null)

export function signOutPreview() {
  previewUser.value = null
  savePreviewUser(null)
}

export function useGuestSignIn() {
  const route = useRoute()
  const { lang } = useI18n()
  const signedIn = useSignedIn()

  return () => {
    const project = route.path.startsWith('/project/')
    if (accountReview && (route.path === '/' || project)) {
      window.location.assign(`/account-preview.html?lang=${lang.value}&from=${project ? 'project' : 'home'}`)
      return
    }
    return signedIn.signIn()
  }
}

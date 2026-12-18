import { ref } from 'vue'
import type { ActiveInteraction, AvatarSource } from '@/apis/account/interactions'

export function previewAvatar(avatar: string | null) {
  return avatar != null && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar) ? avatar : null
}

export type ProfileDraft = ReturnType<typeof createProfileDraft>

export function createProfileDraft(state: Extract<ActiveInteraction, { step: 'resolveIdentity' }>) {
  return {
    expanded: ref(false),
    username: ref(state.profileSuggestion.username),
    editedName: ref(state.profileSuggestion.displayName),
    avatarSource: ref<AvatarSource>(previewAvatar(state.pendingIdentity.avatar) == null ? 'default' : 'provider')
  }
}

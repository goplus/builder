<template>
  <NavbarWrapper class="bg-grey-100 border-b border-grey-400" :centered="!fluid">
    <template #left>
      <NavbarDropdown
        :trigger-radar="{ name: 'project-menu', desc: 'Hover to see project options (create/open project)' }"
      >
        <template #trigger>
          <UIIcon class="w-5 h-5" type="folder" />
        </template>
        <UIMenu>
          <NavbarNewProjectItem :handler="newProjectHandler" />
          <NavbarOpenProjectItem />
        </UIMenu>
      </NavbarDropdown>
      <NavbarLang v-if="!signedIn.isSignedIn" />
      <NavbarTutorials v-if="showTutorialsEntry" />
    </template>
    <template #right>
      <div class="w-85 flex items-center px-3">
        <UITextInput
          v-model:value="searchInput"
          v-radar="{ name: 'search-input', desc: 'Input and press enter to search projects' }"
          :placeholder="$t({ en: 'Search project', zh: '搜索项目' })"
          color="white"
          clearable
          @keypress.enter="handleSearch"
        >
          <template #prefix><UIIcon type="search" /></template>
        </UITextInput>
      </div>
    </template>
  </NavbarWrapper>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getStringParam } from '@/utils/route'
import { UIMenu, UITextInput, UIIcon } from '@/components/ui'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import NavbarDropdown from '../navbar/NavbarDropdown.vue'
import NavbarNewProjectItem from '@/components/navbar/NavbarNewProjectItem.vue'
import NavbarOpenProjectItem from '@/components/navbar/NavbarOpenProjectItem.vue'
import { searchKeywordQueryParamName } from '@/apps/xbuilder/pages/community/search.vue'
import { getSearchRoute } from '@/apps/xbuilder/router'
import NavbarLang from '../navbar/NavbarLang.vue'
import NavbarTutorials from '../navbar/NavbarTutorials.vue'
import { useSignedIn } from '@/stores/user'
import { useCommunityConfig } from './config'

withDefaults(
  defineProps<{
    fluid?: boolean
    newProjectHandler?: () => void | Promise<void>
  }>(),
  {
    fluid: false,
    newProjectHandler: undefined
  }
)

const { showTutorialsEntry } = useCommunityConfig()
const router = useRouter()
const signedIn = useSignedIn()
const searchInput = ref('')

function handleSearch() {
  router.push(getSearchRoute(searchInput.value))
}

// Clear search input when leaving search page
watch(
  () => router.currentRoute.value.meta.isSearch,
  (isSearch, oldIsSearch) => {
    if (oldIsSearch && !isSearch) searchInput.value = ''
  }
)

// Sync search input from query
watch(
  () => router.currentRoute.value,
  (r) => {
    if (r.meta.isSearch) {
      const keywordInQuery = getStringParam(router, searchKeywordQueryParamName)
      if (keywordInQuery != null && keywordInQuery !== searchInput.value) {
        searchInput.value = keywordInQuery
      }
    }
  },
  { immediate: true }
)
</script>

<template>
  <CenteredWrapper class="mt-5" :fluid="fluid">
    <GuestBanner v-if="!signedIn.isSignedIn" class="my-3 mb-8" />
    <ProjectsSection
      v-else
      v-radar="{ name: 'your-projects', desc: 'Section showing user\'s own projects' }"
      context="home"
      :num-in-row="numInRow"
      :link-to="myProjectsRoute"
      :query-ret="myProjects"
    >
      <template #title>
        {{
          $t({
            en: 'Your projects',
            zh: '你的项目'
          })
        }}
      </template>
      <template #link>
        {{
          $t({
            en: 'View all',
            zh: '查看所有'
          })
        }}
      </template>
      <template #empty="emptyProps">
        <MyProjectsEmpty :style="emptyProps.style" :handler="newProjectHandler" />
      </template>
      <ProjectItem
        v-for="project in myProjects.data.value"
        :key="project.id"
        context="mine"
        :project="project"
        @removed="myProjects.refetch()"
      />
    </ProjectsSection>
    <ProjectsSection
      v-radar="{ name: 'community-liking', desc: 'Section showing projects liked by the community' }"
      :link-to="communityLikingRoute"
      context="home"
      :num-in-row="numInRow"
      :query-ret="communityLikingProjects"
    >
      <template #title>
        {{
          $t({
            en: 'The community is liking',
            zh: '大家喜欢的'
          })
        }}
      </template>
      <template #link>
        {{
          $t({
            en: 'View more',
            zh: '查看更多'
          })
        }}
      </template>
      <ProjectItem v-for="project in communityLikingProjects.data.value" :key="project.id" :project="project" />
    </ProjectsSection>
    <ProjectsSection
      v-radar="{ name: 'community-remixing', desc: 'Section showing projects being remixed by the community' }"
      :link-to="communityRemixingRoute"
      context="home"
      :num-in-row="numInRow"
      :query-ret="communityRemixingProjects"
    >
      <template #title>
        {{
          $t({
            en: 'The community is remixing',
            zh: '大家在改编'
          })
        }}
      </template>
      <template #link>
        {{
          $t({
            en: 'View more',
            zh: '查看更多'
          })
        }}
      </template>
      <ProjectItem v-for="project in communityRemixingProjects.data.value" :key="project.id" :project="project" />
    </ProjectsSection>
    <ProjectsSection
      v-if="signedIn.isSignedIn"
      v-radar="{ name: 'following-created', desc: 'Section showing projects created by users you follow' }"
      context="home"
      :num-in-row="numInRow"
      :link-to="followingCreatedRoute"
      :query-ret="followingCreatedProjects"
    >
      <template #title>
        {{
          $t({
            en: 'Users you follow are creating',
            zh: '你关注的用户在创作'
          })
        }}
      </template>
      <template #link>
        {{
          $t({
            en: 'View more',
            zh: '查看更多'
          })
        }}
      </template>
      <ProjectItem v-for="project in followingCreatedProjects.data.value" :key="project.id" :project="project" />
    </ProjectsSection>
  </CenteredWrapper>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { ExploreOrder, ProjectType, exploreProjects, listSignedInUserProjects } from '@/apis/project'
import { getExploreRoute, getUserPageRoute } from '../../router'
import { useSignedIn } from '@/stores/user'
import { useResponsive } from '@/components/ui'
import ProjectsSection from '@/components/community/ProjectsSection.vue'
import CenteredWrapper from '@/components/common/CenteredWrapper.vue'
import ProjectItem from '@/components/project/ProjectItem.vue'
import MyProjectsEmpty from '@/components/community/MyProjectsEmpty.vue'
import GuestBanner from '@/components/community/home/banner/GuestBanner.vue'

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

usePageTitle([])

const isDesktopLarge = useResponsive('desktop-large')
const numInRow = computed(() => (isDesktopLarge.value ? 5 : 4))
const signedIn = useSignedIn()

const myProjectsRoute = computed(() => {
  if (signedIn.username == null) return ''
  return getUserPageRoute(signedIn.username, 'projects')
})

const myProjects = useQuery({
  queryFn: async () => {
    if (signedIn.username == null) return []
    const { data: projects } = await listSignedInUserProjects({
      type: ProjectType.Game,
      pageIndex: 1,
      pageSize: numInRow.value,
      orderBy: 'updatedAt',
      sortOrder: 'desc'
    })
    return projects
  },
  failureSummaryMessage: { en: 'Failed to load projects', zh: '加载失败' }
})

const communityLikingRoute = getExploreRoute(ExploreOrder.MostLikes)

const communityLikingProjects = useQuery({
  queryFn: () => exploreProjects({ type: ProjectType.Game, order: ExploreOrder.MostLikes, count: numInRow.value }),
  failureSummaryMessage: { en: 'Failed to load projects', zh: '加载失败' }
})

const communityRemixingRoute = getExploreRoute(ExploreOrder.MostRemixes)

const communityRemixingProjects = useQuery({
  queryFn: () => exploreProjects({ type: ProjectType.Game, order: ExploreOrder.MostRemixes, count: numInRow.value }),
  failureSummaryMessage: { en: 'Failed to load projects', zh: '加载失败' }
})

const followingCreatedRoute = computed(() => getExploreRoute(ExploreOrder.FollowingCreated))

const followingCreatedProjects = useQuery({
  queryFn: async () => {
    if (signedIn.username == null) return []
    return exploreProjects({ type: ProjectType.Game, order: ExploreOrder.FollowingCreated, count: numInRow.value })
  },
  failureSummaryMessage: { en: 'Failed to load projects', zh: '加载失败' }
})
</script>

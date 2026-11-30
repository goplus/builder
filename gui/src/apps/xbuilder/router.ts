import type { App } from 'vue'
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import type { ExploreOrder } from '@/apis/project'
import { searchKeywordQueryParamName } from './pages/community/search.vue'

export function getProjectEditorRoute(ownerName: string, projectName: string, publish = false) {
  ownerName = encodeURIComponent(ownerName)
  projectName = encodeURIComponent(projectName)
  return publish ? `/editor/${ownerName}/${projectName}?publish` : `/editor/${ownerName}/${projectName}`
}

export function getOwnProjectEditorRoute(projectName: string, publish = false) {
  projectName = encodeURIComponent(projectName)
  return publish ? `/editor/${projectName}?publish` : `/editor/${projectName}`
}

export function getProjectPageRoute(owner: string, name: string) {
  return `/project/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
}

export function getProjectStartRoute(owner: string, name: string) {
  return `${getProjectPageRoute(owner, name)}/start`
}

export function getProjectPlaygroundRoute(owner: string, name: string) {
  return `${getProjectPageRoute(owner, name)}/playground`
}

export type UserTab = 'overview' | 'projects' | 'likes' | 'followers' | 'following'

export function getUserPageRoute(name: string, tab: UserTab = 'overview') {
  const base = `/user/${encodeURIComponent(name)}`
  if (tab === 'overview') return base
  return `${base}/${tab}`
}

export function getProjectShareRoute(owner: string, name: string) {
  return getProjectPageRoute(owner, name)
}

export function getSearchRoute(keyword: string = '') {
  return keyword !== '' ? `/search?${searchKeywordQueryParamName}=${encodeURIComponent(keyword)}` : '/search'
}

export function getExploreRoute(order?: ExploreOrder) {
  return order == null ? '/explore' : `/explore?o=${encodeURIComponent(order)}`
}

export function getCoursePlaygroundRoute(courseSeriesID: string, courseID: string) {
  return `/course/${encodeURIComponent(courseSeriesID)}/${encodeURIComponent(courseID)}/playground`
}

export function getCourseStartRoute(courseSeriesID: string, courseID: string) {
  return `/course/${encodeURIComponent(courseSeriesID)}/${encodeURIComponent(courseID)}/start`
}

/** Optionally locate a course within the series page after its data loads. */
export function getCourseSeriesPageRoute(courseSeriesID: string, courseID: string | null = null) {
  const route = `/course-series/${encodeURIComponent(courseSeriesID)}`
  return courseID == null ? route : `${route}#course-${encodeURIComponent(courseID)}`
}

export function getCourseEditorRoute(courseSeriesID: string, courseID: string, inCourseEditorPath: string[] = []) {
  const base = `/course-editor/${encodeURIComponent(courseSeriesID)}/${encodeURIComponent(courseID)}/edit`
  if (inCourseEditorPath.length === 0) return base
  return `${base}/${inCourseEditorPath.map(encodeURIComponent).join('/')}`
}

/** Course management, at the series of `courseSeriesID` or at the list of series when it is omitted. */
export function getCourseManagementRoute(courseSeriesID?: string) {
  if (courseSeriesID == null) return '/course-management'
  return `/course-management/${encodeURIComponent(courseSeriesID)}`
}

export const homePageName = 'home'

declare module 'vue-router' {
  interface RouteMeta {
    /** Whether the route is a search page */
    isSearch?: boolean
  }
}

const routes: Array<RouteRecordRaw> = [
  {
    path: '/',
    component: () => import('./pages/community/index.vue'),
    children: [
      {
        path: '/',
        name: homePageName,
        component: () => import('./pages/community/home.vue')
      },
      {
        path: '/explore',
        component: () => import('./pages/community/explore.vue')
      },
      {
        path: '/search',
        component: () => import('./pages/community/search.vue'),
        meta: { isSearch: true }
      },
      {
        path: '/user/:nameInput',
        component: () => import('./pages/community/user/index.vue'),
        props: true,
        children: [
          {
            path: '',
            component: () => import('./pages/community/user/overview.vue'),
            props: true
          },
          {
            path: 'projects',
            component: () => import('./pages/community/user/projects.vue'),
            props: true
          },
          {
            path: 'likes',
            component: () => import('./pages/community/user/likes.vue'),
            props: true
          },
          {
            path: 'followers',
            component: () => import('./pages/community/user/followers.vue'),
            props: true
          },
          {
            path: 'following',
            component: () => import('./pages/community/user/following.vue'),
            props: true
          }
        ]
      },
      {
        path: '/project/:ownerInput/:nameInput',
        component: () => import('./pages/community/project/index.vue'),
        props: true
      }
    ]
  },
  {
    path: '/project/:ownerInput/:nameInput/start',
    component: () => import('./pages/tutorials/project-start.vue'),
    props: true
  },
  {
    path: '/project/:ownerInput/:nameInput/playground/:inPlaygroundPath*',
    component: () => import('./pages/tutorials/project-playground.vue'),
    props: true
  },
  {
    path: '/editor',
    redirect: '/'
  },
  {
    path: '/editor/:ownerNameInput/:projectNameInput/:inEditorPath*',
    component: () => import('./pages/editor/index.vue'),
    props: true
  },
  {
    path: '/tutorials',
    component: () => import('./pages/tutorials/index.vue')
  },
  {
    path: '/course-management',
    component: () => import('./pages/course-management/index.vue'),
    children: [
      {
        path: '',
        component: () => import('./pages/course-management/series-list.vue')
      },
      {
        path: ':courseSeriesIdInput',
        component: () => import('./pages/course-management/series.vue'),
        props: true
      }
    ]
  },
  {
    path: '/course/:courseSeriesIdInput/:courseIdInput/start',
    component: () => import('./pages/tutorials/course-start.vue'),
    props: true
  },
  {
    path: '/course/:courseSeriesIdInput/:courseIdInput/playground/:inPlaygroundPath*',
    component: () => import('./pages/tutorials/course-playground.vue'),
    props: true
  },
  {
    path: '/course-series/:courseSeriesIdInput',
    component: () => import('./pages/tutorials/course-series.vue'),
    props: true
  },
  {
    path: '/course-editor/:courseSeriesIdInput/:courseIdInput/:inEditorPath*',
    component: () => import('./pages/course-editor/index.vue'),
    props: true
  },
  {
    path: '/editor/:projectNameInput',
    component: () => import('./pages/editor/own-project.vue'),
    props: true
  },
  {
    path: '/sign-in/callback',
    component: () => import('./pages/sign-in/callback.vue')
  },
  {
    path: '/share/:owner/:name',
    redirect: (to) => getProjectPageRoute(to.params.owner as string, to.params.name as string)
  },
  {
    path: '/docs',
    children: [
      {
        path: 'api/:pathMatch(.*)?',
        component: () => import('./pages/docs/api.vue')
      },
      {
        path: 'ui-design',
        component: () => import('./pages/docs/ui-design/index.vue')
      },
      {
        path: 'ui-design/spotlight',
        component: () => import('./pages/docs/ui-design/spotlight.vue')
      }
    ]
  },
  {
    path: '/admin',
    component: () => import('./pages/admin/index.vue'),
    children: [
      {
        path: 'users',
        component: () => import('./pages/admin/users.vue')
      },
      {
        path: 'users/:userID',
        component: () => import('./pages/admin/user.vue'),
        props: true
      },
      {
        path: 'users/:userID/app-grants/:grantID',
        component: () => import('./pages/admin/grant.vue'),
        props: true
      },
      {
        path: 'apps',
        component: () => import('./pages/admin/apps.vue')
      },
      {
        path: 'apps/:appID',
        component: () => import('./pages/admin/app.vue'),
        props: true
      },
      {
        path: 'apps/:appID/oauth-clients/:oauthClientID',
        component: () => import('./pages/admin/oauth-client.vue'),
        props: true
      },
      {
        path: 'audit-logs',
        component: () => import('./pages/admin/audit-logs.vue')
      },
      {
        path: 'feedback',
        component: () => import('./pages/admin/feedback-list.vue')
      },
      {
        path: 'feedback/:feedbackID',
        component: () => import('./pages/admin/feedback.vue'),
        props: true
      }
    ]
  },
  {
    // Not a child of `/admin`, whose layout does not fit the editor.
    path: '/admin/feedback/:feedbackID/project-snapshot/:inEditorPath*',
    component: () => import('./pages/admin/feedback-project-snapshot.vue'),
    props: true
  },
  {
    path: '/:pathMatch(.*)*',
    component: () => import('./pages/404/index.vue')
  }
]

const router = createRouter({
  history: createWebHistory(''),
  routes
})

export const initRouter = (app: App) => {
  app.use(router)
  return router
}

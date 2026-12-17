<script setup lang="ts">
import { computed, h, nextTick, onMounted, ref, watch, type FunctionalComponent } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import MarkdownView from '@/components/common/markdown-vue/MarkdownView'
import logo from '@/components/navbar/logo.svg'
import { usePageTitle } from '@/utils/utils'
import { anchor, base, chapters, chapterContent, linkTo, revision, shortRevision, slugOf } from './reference'

const route = useRoute()
const router = useRouter()
const revisionLabel = import.meta.env.DEV ? 'Local base' : 'Revision'
const slug = computed(() => String(route.params.chapter ?? ''))
const current = computed(() => chapters.find((c) => c.slug === slug.value)!)
const content = computed(() => chapterContent(slug.value))
const chapterUrl = (id: string) => (id ? base + '/' + id : base)
usePageTitle(() => [
  { en: current.value.label, zh: current.value.label },
  { en: 'Project specification', zh: '项目规范' }
])

const link: FunctionalComponent<{ href?: string }> = (props, { slots }) => {
  if (!props.href) return slots.default?.()
  const href = linkTo(slug.value, props.href)
  return href.startsWith('/') ? h(RouterLink, { to: href }, slots) : h('a', { href }, slots.default?.())
}
link.props = ['href']

const reader = ref<HTMLElement>()
// Keep links to sections that moved between chapters working.
const movedSections: Record<string, string> = {
  '/project#metadata': '/project#project-metadata',
  '/project#metadata-example': '/storage#metadata-example',
  '/project#examples': '/storage#builder-meta',
  '/project#project-identity': '/storage#cloud-storage',
  '#reading-and-writing': '#how-to-read-this-specification',
  '#install-this-revision': '/usage#install-this-revision',
  '#validating-json-files': '/usage#validating-json-files',
  '#conformance-tests': '/usage#conformance-tests',
  '#cases-example': '/usage#cases-example',
  '#roundtrip-example': '/usage#roundtrip-example',
  '#examples': '/usage#conformance-tests'
}
function scrollToSection() {
  const redirect = movedSections[route.path.slice(base.length) + route.hash]
  if (redirect) {
    void router.replace(base + redirect)
    return
  }
  const hash = route.hash === '#examples' ? '#' + content.value.sections.find((s) => s.examples.length)?.id : route.hash
  const target = hash ? document.getElementById(hash.slice(1)) : null
  if (target instanceof HTMLDetailsElement) target.open = true
  if (target != null) target.scrollIntoView()
  else reader.value?.scrollTo(0, 0)
}
onMounted(scrollToSection)
watch(
  () => route.fullPath,
  () => nextTick(scrollToSection)
)
</script>

<template>
  <div class="spec">
    <header>
      <RouterLink to="/"><img :src="logo" alt="XBuilder" /></RouterLink>
      <RouterLink :to="base" class="title">Project specification</RouterLink>
      <a
        v-if="revision"
        class="revision"
        :href="`https://github.com/goplus/builder/tree/${revision}/project-spec`"
        :title="revision"
      >
        {{ revisionLabel }} <code>{{ shortRevision(revision) }}</code>
      </a>
      <span v-else class="revision">Unknown revision</span>
      <RouterLink class="api" to="/docs/api">API reference ↗</RouterLink>
    </header>
    <div class="layout">
      <nav aria-label="Project specification">
        <template v-for="chapter in chapters" :key="chapter.slug">
          <h2 v-if="chapter.slug === ''">Getting started</h2>
          <h2 v-if="chapter.slug === 'project'">Project specification</h2>
          <h2 v-if="chapter.slug === 'game'">Project types</h2>
          <h2 v-if="chapter.slug === 'spx'">Upstream formats</h2>
          <RouterLink :to="chapterUrl(chapter.slug)" :aria-current="chapter === current ? 'page' : undefined">{{
            chapter.label
          }}</RouterLink>
          <div v-if="chapter === current && content.sections.length" class="subnav">
            <RouterLink
              v-for="{ id, title, depth } in content.sections"
              :key="id"
              :class="{ nested: depth === 3 }"
              :to="'#' + id"
              :aria-current-value="route.hash === '#' + id ? 'location' : 'false'"
              >{{ title }}</RouterLink
            >
          </div>
        </template>
      </nav>
      <main ref="reader">
        <article :key="slug">
          <MarkdownView class="prose" :value="content.intro" :components="{ link }" complete />
          <section v-for="{ id, title, depth, body, table, examples } in content.sections" :id="id" :key="id">
            <component :is="depth === 3 ? 'h3' : 'h2'">
              <RouterLink :to="'#' + id">{{ title }}</RouterLink>
            </component>
            <MarkdownView v-if="body" class="prose" :value="body" :components="{ link }" complete />
            <template v-if="table">
              <div class="table-tools">
                <span v-for="parent in table.parents" :key="parent.$id">
                  Extends
                  <RouterLink :to="chapterUrl(slugOf(parent)) + '#' + anchor(parent)"
                    >SPX {{ parent.title }}</RouterLink
                  >
                </span>
                <a :href="table.url" target="_blank" rel="noopener" :aria-label="title + ' JSON Schema'"
                  >JSON Schema ↗</a
                >
              </div>
              <div class="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Type or values</th>
                      <th>Required</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in table.rows" :key="row.name">
                      <td>
                        <code>{{ row.name }}</code>
                        <div v-if="row.notes" class="notes">{{ row.notes }}</div>
                      </td>
                      <td>
                        <code
                          ><template v-for="(part, i) in row.type" :key="i"
                            ><template v-if="typeof part === 'string'">{{ part }}</template
                            ><RouterLink v-else :to="chapterUrl(slugOf(part)) + '#' + anchor(part)">{{
                              part.title
                            }}</RouterLink></template
                          ></code
                        >
                      </td>
                      <td>{{ row.required ? 'Yes' : 'No' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
            <details v-for="example in examples" :id="example.id" :key="example.id" :open="example.open">
              <summary><span v-if="slug">Example </span>{{ example.name }}</summary>
              <pre>{{ example.code }}</pre>
            </details>
          </section>
        </article>
      </main>
    </div>
  </div>
</template>

<style scoped>
.spec {
  --ink: #192838;
  --muted: #566677;
  --line: #e1e7ec;
  --accent: #007480;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  color: var(--ink);
  background: white;
  font:
    15px/1.75 Inter,
    sans-serif;
}
header {
  display: flex;
  align-items: center;
  padding: 0 32px;
  height: 64px;
  flex: none;
  border-bottom: 1px solid var(--line);
}
header img {
  display: block;
  width: 102px;
}
.title {
  font-size: 16px;
  font-weight: 600;
  border-left: 1px solid var(--line);
  padding-left: 20px;
  margin-left: 20px;
}
.revision {
  margin-left: 14px;
  font-size: 12px;
  color: var(--muted);
}
.revision code {
  font-family: ui-monospace, monospace;
  color: var(--accent);
}
a.revision:hover {
  text-decoration: underline;
}
.api {
  margin-left: auto;
  font-size: 14px;
  color: var(--accent);
}
.layout {
  display: grid;
  grid-template-columns: clamp(240px, 22vw, 330px) minmax(0, 1fr);
  min-height: 0;
  flex: 1;
}
nav,
main {
  overflow: auto;
}
nav {
  background: #f8fafb;
  border-right: 1px solid var(--line);
  padding: 32px 22px;
  font-size: 14px;
}
nav h2 {
  font-weight: 650;
  font-size: 12px;
  letter-spacing: 0.085em;
  text-transform: uppercase;
  color: var(--muted);
  margin: 0 12px 10px;
}
nav h2:not(:first-child) {
  margin-top: 26px;
}
nav a {
  display: block;
  padding: 7px 12px;
  border-radius: 7px;
}
nav a:hover {
  background: #edf2f5;
}
nav > [aria-current='page'] {
  background: #dff4f4;
  color: var(--accent);
  font-weight: 600;
}
.subnav {
  margin: 6px 0 8px 16px;
  padding-left: 6px;
  border-left: 1px solid #cedae1;
  color: var(--muted);
  font-size: 13px;
}
.subnav a {
  padding-block: 4px;
}
.subnav a.nested {
  padding-left: 24px;
}
.subnav [aria-current='location'] {
  background: #e6f3f4;
  color: var(--accent);
  font-weight: 600;
}
a {
  text-decoration: none;
  color: inherit;
}
article {
  max-width: 900px;
  padding: 48px 44px 100px;
  margin: auto;
  overflow-wrap: anywhere;
}
article :deep(a) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: #92ccce;
}
article :deep(a:hover) {
  text-decoration-color: currentColor;
}
article :deep(h1) {
  font-size: 34px;
  font-weight: 690;
  letter-spacing: -0.035em;
  line-height: 1.22;
  margin-bottom: 20px;
}
article :deep(h2) {
  font-size: 23px;
  font-weight: 640;
  letter-spacing: -0.025em;
  margin: 38px 0 15px;
  line-height: 1.35;
}
article h3 {
  font-size: 19px;
  font-weight: 640;
  margin: 30px 0 12px;
}
article :deep(p),
article :deep(li) {
  margin: 0 0 14px;
}
article :deep(ul),
article :deep(ol) {
  padding-left: 24px;
  list-style: disc;
}
article :deep(ol) {
  list-style: decimal;
}
article :deep(strong) {
  font-weight: 650;
}
article :deep(code),
pre {
  font:
    0.9em/1.6 ui-monospace,
    monospace;
}
.prose :deep(:not(pre) > code) {
  background: #eff3f6;
  padding: 2px 4px;
  border-radius: 4px;
}
article :deep(table) {
  font-size: 14px;
  line-height: 1.6;
  text-align: left;
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  margin: 18px 0 24px;
}
article :deep(th) {
  background: #f3f7f9;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
}
article :deep(td),
article :deep(th) {
  padding: 12px 16px;
  vertical-align: top;
}
article :deep(td) {
  border-top: 1px solid var(--line);
}
section,
details {
  scroll-margin-top: 32px;
}
section :is(h2, h3) a {
  color: inherit;
  text-decoration: none;
}
section :is(h2, h3) a:hover::after {
  content: ' #';
  color: var(--accent);
}
.notes {
  color: var(--muted);
  font-size: 13px;
}
.notes {
  margin-top: 5px;
}
.table-tools {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 13px;
  color: var(--muted);
}
.table-tools > a {
  margin-left: auto;
  color: var(--muted);
  text-decoration: none;
}
.table-tools > a:hover {
  color: var(--accent);
  text-decoration: underline;
}
.scroll {
  overflow-x: auto;
}
.scroll table {
  min-width: 490px;
  margin-top: 6px;
  margin-bottom: 12px;
}
.scroll th:last-child {
  white-space: nowrap;
  width: 100px;
}
.scroll td:first-child {
  width: 50%;
}
details {
  border: 1px solid var(--line);
  border-radius: 9px;
  margin-bottom: 10px;
  overflow: hidden;
}
summary {
  padding: 10px 16px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 550;
  color: var(--accent);
}
summary span {
  color: var(--muted);
  margin-right: 12px;
  font-size: 13px;
}
summary:hover {
  background: #f3f7f9;
}
.prose :deep(pre) {
  margin-bottom: 12px;
  border-radius: 8px;
  white-space: pre-wrap;
}
.prose :deep(code.language-sh) {
  user-select: all;
}
article :deep(pre) {
  overflow: auto;
  background: #172835;
  color: #e1f1f3;
  padding: 20px;
  max-height: 480px;
}
@media (max-width: 760px) {
  header {
    padding: 0 15px;
    height: 70px;
    display: grid;
    grid-template-columns: auto 1fr auto;
    grid-template-rows: 1fr 1fr;
  }
  header > a:first-child,
  .api {
    grid-row: 1 / 3;
  }
  .api {
    grid-column: 3;
  }
  .revision {
    grid-column: 2;
    grid-row: 2;
    align-self: start;
    margin-left: 21px;
    font-size: 11px;
  }
  header img {
    width: 84px;
  }
  .title {
    align-self: end;
    font-size: 13px;
    padding-left: 10px;
    margin-left: 10px;
  }
  .api {
    font-size: 12px;
  }
  .layout {
    display: flex;
    flex-direction: column;
  }
  nav {
    display: flex;
    flex: none;
    padding: 8px;
    gap: 4px;
    white-space: nowrap;
    border-bottom: 1px solid var(--line);
  }
  nav h2,
  .subnav {
    display: none;
  }
  article {
    padding: 28px 18px 80px;
  }
  article :deep(h1) {
    font-size: 28px;
  }
  article :deep(td),
  article :deep(th) {
    padding: 10px;
  }
}
</style>

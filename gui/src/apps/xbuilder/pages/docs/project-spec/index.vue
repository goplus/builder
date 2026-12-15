<script setup lang="ts">
import { computed, h, nextTick, onMounted, ref, watch, type FunctionalComponent } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import MarkdownView from '@/components/common/markdown-vue/MarkdownView'
import logo from '@/components/navbar/logo.svg'
import { usePageTitle } from '@/utils/utils'
import { anchor, base, chapters, examples, fields, linkTo, markdown, schemas, slugOf } from './reference'

const route = useRoute()
const slug = computed(() => String(route.params.chapter ?? ''))
const current = computed(() => chapters.find((c) => c.slug === slug.value)!)
const tables = computed(() =>
  schemas
    .filter((doc) => slugOf(doc) === slug.value)
    .map((doc) => ({
      doc,
      id: anchor(doc),
      rows: fields(doc)
    }))
)
const samples = computed(() => Object.entries(examples(slug.value)))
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
function scrollToSection() {
  const target = route.hash ? document.getElementById(route.hash.slice(1)) : null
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
      <RouterLink class="api" to="/docs/api">API reference ↗</RouterLink>
    </header>
    <div class="layout">
      <nav aria-label="Project specification">
        <template v-for="chapter in chapters" :key="chapter.slug">
          <h2 v-if="chapter.slug === ''">Getting started</h2>
          <h2 v-if="chapter.slug === 'spx'">Content formats</h2>
          <RouterLink :to="chapterUrl(chapter.slug)" :aria-current="chapter === current ? 'page' : undefined">{{
            chapter.label
          }}</RouterLink>
          <div v-if="chapter === current && (tables.length || samples.length)" class="subnav">
            <RouterLink
              v-for="{ doc, id } in tables"
              :key="id"
              :to="'#' + id"
              :aria-current-value="route.hash === '#' + id ? 'location' : 'false'"
              >{{ doc.title }}</RouterLink
            >
            <RouterLink
              v-if="samples.length"
              to="#examples"
              :aria-current-value="route.hash === '#examples' ? 'location' : 'false'"
              >Examples</RouterLink
            >
          </div>
        </template>
      </nav>
      <main ref="reader">
        <article :key="slug">
          <MarkdownView class="prose" :value="markdown(slug)" :components="{ link }" complete />
          <section v-for="{ doc, id, rows } in tables" :id="id" :key="id">
            <h2>
              <RouterLink :to="'#' + id">{{ doc.title }}</RouterLink>
            </h2>
            <p class="path">{{ slug }}/{{ id }}.schema.json</p>
            <p v-for="part in doc.allOf" :key="part.$ref">
              Extends <RouterLink v-if="part.$ref" :to="linkTo(slug, part.$ref)">{{ part.$ref }}</RouterLink>
            </p>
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
                  <tr v-for="row in rows" :key="row.name">
                    <td>
                      <code>{{ row.name }}</code>
                      <div v-if="row.notes" class="notes">{{ row.notes }}</div>
                      <RouterLink
                        v-for="refDoc in row.references"
                        :key="refDoc.$id"
                        :to="chapterUrl(slugOf(refDoc)) + '#' + anchor(refDoc)"
                        >{{ refDoc.title }} →</RouterLink
                      >
                    </td>
                    <td>
                      <code>{{ row.type }}</code>
                    </td>
                    <td>{{ row.required ? 'Yes' : 'No' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <details>
              <summary>View JSON Schema</summary>
              <pre>{{ JSON.stringify(doc, null, 2) }}</pre>
            </details>
          </section>
          <section v-if="samples.length" id="examples">
            <h2>Examples</h2>
            <details v-for="[key, value] in samples" :id="key + '-example'" :key="key">
              <summary>{{ key }}.json</summary>
              <pre>{{ JSON.stringify(value, null, 2) }}</pre>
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
pre,
.path {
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
section h2 a {
  color: inherit;
  text-decoration: none;
}
section h2 a:hover::after {
  content: ' #';
  color: var(--accent);
}
.path,
.notes {
  color: var(--muted);
  font-size: 13px;
}
.notes {
  margin-top: 5px;
}
.scroll {
  overflow-x: auto;
}
.scroll table {
  min-width: 490px;
  margin-bottom: 12px;
}
.scroll th:last-child {
  white-space: nowrap;
  width: 100px;
}
.scroll td:first-child {
  width: 50%;
}
.scroll td:first-child > a {
  display: block;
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
summary:hover {
  background: #f3f7f9;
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
    height: 54px;
  }
  header img {
    width: 84px;
  }
  .title {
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

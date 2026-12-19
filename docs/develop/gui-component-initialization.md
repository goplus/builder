# Initializing GUI components with queries

An editor can have a usable project model before its code editor is ready to receive input. Give those two milestones separate query results when consumers need the model to finish initialization. For example, a Game editor page uses its state query to mount the editor and its combined initialization query to decide when to uncover it.

## Own the state where it is created

Use `useQueryV2` for asynchronous construction. Return the initialized instance from the query so that data, loading, errors and retries describe the same attempt. Choose dependencies according to what requires a new instance. A change of project can require a new editor state; switching tabs can reuse it. When tracking an instance by reference, read the reactive prop synchronously in the query function. Explicit query keys are compared by value.

Tie resources created by each attempt to its signal, including resources allocated before a later initialization step can throw. If mounted descendants use the old instance during teardown, withdraw it first and dispose it after Vue updates the DOM.

## Compose initialization across components

A child that owns part of initialization can expose `initQuery` using `defineExpose({ initQuery })`. Its data is the value the parent needs once ready. The parent can follow that query through the template ref and combine it with its own prerequisites:

```ts
const editor = useTemplateRef<InstanceType<typeof GameEditor>>('editor')
const editorQuery = followQuery(() => editor.value?.initQuery)
const initQuery = useQueryV2({
  queryFn: (ctx) => Promise.all([
    composeQuery(ctx, stateQuery, [{ en: 'Loading project...', zh: '加载项目中...' }]),
    composeQuery(ctx, editorQuery, [{ en: 'Loading editor...', zh: '加载编辑器中...' }])
  ])
})
```

Bind the child's state prop to the state query. Mount the child while the combined query is loading: waiting for the combined result before mounting the child would make each wait for the other. `followQuery` represents an absent child as pending and follows its replacement. `composeQuery` propagates progress and errors, and gives a stage a description or weight when needed.

`EditorPageQueryOverlay` can display the combined query while keeping its default slot mounted and inert. Its optional `overlay-header` slot supplies a placeholder navbar. Retrying an error with `refetch({ failedOnly: true })` reuses successful dependencies. Register the query's loading flag with the relevant readiness boundary; a hidden editor that retains its state should only block page readiness while active.

Keep domain events for actions such as completing or restarting a course. A learning session can finish initialization and still fail later during script execution. Its restart action can have a different meaning from retrying a failed editor dependency.

See the [query API](../../gui/src/utils/query/README.md) and the [embedded Game editor host](../../gui/src/components/editor/playground-course/project/SpxProjectEditorHost.vue).

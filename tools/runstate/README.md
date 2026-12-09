# runstate

Package `runstate` lets project code keep string entries across runs of the same project, such as whether the learner
has already seen something in a course.

```go
import "github.com/goplus/builder/tools/runstate"

if _, seen := runstate.Get("intro"); !seen {
	// ...
	runstate.Set("intro", "seen")
}
```

The module has three packages:

- `runstate`: the API project code imports. The game runtime (`../ispx`) registers it with the interpreter, and the
  language server (`../spxls`) includes it so that project code using it type-checks.
- `store`: holds the storage behind `runstate`. Runtimes replace it with `store.Use`. It is not registered with the
  interpreter, so project code cannot replace it.
- `webstorage`: keeps the entries of one project in web storage, under keys that no other project can address, up to
  64 KiB. In Builder, ispx installs a session storage store for the project key that the runner passes in before each
  run.

The project key comes from the `key` of the `GameProject` being run. Without a key, `Set` fails with
`runstate.ErrUnavailable`.

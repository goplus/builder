//go:build js && wasm

package main

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"syscall/js"

	"github.com/goplus/ixgo"
	"github.com/goplus/ixgo/xgobuild"
	"github.com/goplus/mod/modfile"
	"github.com/goplus/spx/v4/pkg/ispx"
)

func init() {
	// NOTE: Keep in sync with spx's class framework registration.
	xgobuild.RegisterProject(&modfile.Project{
		Ext:      ".spx",
		Class:    "Game",
		Works:    []*modfile.Class{{Ext: ".spx", Class: "SpriteImpl", Embedded: true}},
		PkgPaths: []string{"github.com/goplus/spx/v4", "math"},
		Import:   []*modfile.Import{{Name: "ai", Path: "github.com/goplus/builder/tools/ai"}},
	})
}

// ispxInit initializes the ispx interpreter with extended capabilities.
func ispxInit() error {
	ixgoCtx := ispx.NewContext(ixgo.SupportMultipleInterp | ixgo.EnableCachedReg)
	ixgoCtx.Lookup = nil // Let [ispx.Init] handle the lookup.
	ixgoCtx.SetPanic(logWithPanicInfo)
	trackLocation := js.Global().Get("__xb_track_execution_location")
	if trackLocation.Type() == js.TypeBoolean && trackLocation.Bool() {
		// The tracking session shares the iframe's lifetime, including game reruns.
		ixgoCtx.SetExecutionTracker(newExecutionTracker(logExecutionLocations))
	}

	// Override fmt.Print* functions to log with caller info.
	ixgoCtx.RegisterExternal("fmt.Print", func(frame *ixgo.Frame, a ...any) (n int, err error) {
		msg := fmt.Sprint(a...)
		logWithCallerInfo(msg, frame)
		return len(msg), nil
	})
	ixgoCtx.RegisterExternal("fmt.Printf", func(frame *ixgo.Frame, format string, a ...any) (n int, err error) {
		msg := fmt.Sprintf(format, a...)
		logWithCallerInfo(msg, frame)
		return len(msg), nil
	})
	ixgoCtx.RegisterExternal("fmt.Println", func(frame *ixgo.Frame, a ...any) (n int, err error) {
		msg := fmt.Sprintln(a...)
		logWithCallerInfo(msg, frame)
		return len(msg), nil
	})

	if err := initAI(ixgoCtx); err != nil {
		return fmt.Errorf("failed to init ai: %w", err)
	}

	return ispx.Init(ixgoCtx)
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--list-imports" {
		paths := append(ixgo.PackageList(), "unsafe")
		slices.Sort(paths)
		if err := json.NewEncoder(os.Stdout).Encode(slices.Compact(paths)); err != nil {
			panic(err)
		}
		return
	}
	if err := ispxInit(); err != nil {
		panic(err)
	}
	select {}
}

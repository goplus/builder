//go:build js && wasm

package main

import (
	"fmt"
	"syscall/js"

	"github.com/goplus/builder/tools/ai"
	"github.com/goplus/builder/tools/ai/wasmtrans"
	"github.com/goplus/builder/tools/hosthttp"
	"github.com/goplus/ixgo"
)

func init() {
	js.Global().Set("xbuilder_set_ai_description", js.FuncOf(setAIDescription))
	js.Global().Set("xbuilder_set_ai_interaction_transport", js.FuncOf(setAIInteractionTransport))
}

// initAI initializes AI integration for the ispx interpreter.
func initAI(ixgoCtx *ixgo.Context) error {
	// Register patch for ai to support functions with generic type like [ai.XGot_Player_XGox_OnCmd].
	//
	// See https://github.com/goplus/builder/issues/765#issuecomment-2313915805.
	if err := ixgoCtx.RegisterPatch("github.com/goplus/builder/tools/ai", `
package ai

import . "github.com/goplus/builder/tools/ai"

func XGot_Player_XGox_OnCmd[T any](p *Player, handler func(cmd T) error) {
	var cmd T
	PlayerOnCmd_(p, cmd, handler)
}
`); err != nil {
		return fmt.Errorf("failed to register ai patch: %w", err)
	}

	return nil
}

// setAIDescription sets or clears the default knowledge base for the next game.
func setAIDescription(_ js.Value, args []js.Value) any {
	if len(args) == 0 || args[0].IsNull() {
		ai.SetDefaultKnowledgeBase(nil)
		return nil
	}
	ai.SetDefaultKnowledgeBase(map[string]any{
		"AI-generated descriptive summary of the game world": args[0].String(),
	})
	return nil
}

func setAIInteractionTransport(_ js.Value, args []js.Value) any {
	if len(args) == 0 || args[0].Type() != js.TypeObject {
		ai.SetDefaultTransport(nil)
		return nil
	}
	ai.SetDefaultTransport(wasmtrans.New(hosthttp.NewClient(args[0])))
	return nil
}

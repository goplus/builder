//go:build js && wasm

package main

import (
	"syscall/js"
	"testing"

	"github.com/goplus/builder/tools/ai"
)

func TestClearAIDescription(t *testing.T) {
	defer ai.SetDefaultKnowledgeBase(ai.DefaultKnowledgeBase())
	setDescription := js.Global().Get("xbuilder_set_ai_description")
	setDescription.Invoke("A test game")
	if ai.DefaultKnowledgeBase() == nil {
		t.Fatal("expected a knowledge base for the AI project")
	}
	setDescription.Invoke(js.Null())
	if ai.DefaultKnowledgeBase() != nil {
		t.Fatal("expected null to clear the previous game's knowledge base")
	}
}

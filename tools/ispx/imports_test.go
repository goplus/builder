package main

import (
	"strings"
	"testing"
)

func TestBrowserGameImports(t *testing.T) {
	for _, source := range []string{
		"import js \"syscall/js\"\n",
		"import _ \"unsafe\"\n",
		"import (\n  `net/http`\n)\n",
	} {
		err := checkProjectImports("main.spx", []byte(source))
		if err == nil || !strings.Contains(err.Error(), "unavailable in XBuilder games") {
			t.Errorf("checking %q: got %v, want restricted package error", source, err)
		}
	}

	source := "import \"fmt\"\nvar player ai.Player\nonStart => { fmt.Println(42) }\n"
	if err := checkProjectImports("main.spx", []byte(source)); err != nil {
		t.Fatal(err)
	}
}

package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestMakeSourceMap(t *testing.T) {
	sources := map[string]sourceFile{
		"/first.go": {
			name: "go/first.go",
			text: "a\u4e16\u754c\U0001f600x\n",
		},
		"/second.go": {
			name: "go/second.go",
			text: "\nreturn y\n",
		},
	}
	positions := []sourcePoint{
		{Offset: 3, File: "/first.go", Line: 1, Column: 1},
		{Offset: 8, File: "/first.go", Line: 1, Column: 12},
		{Offset: 9},
		{Offset: 13, File: "/generated.go", Line: 1, Column: 1},
		{Offset: 15, File: "/second.go", Line: 2, Column: 1},
	}
	mapping, err := makeSourceMap("ispx.wasm", positions, sources)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := mapping.Mappings, "GAAA,KAAK,C,MCCL"; got != want {
		t.Errorf("mappings = %q, want %q", got, want)
	}
	if got, want := mapping.Sources, []string{"go/first.go", "go/second.go"}; !slices.Equal(got, want) {
		t.Errorf("sources = %q, want %q", got, want)
	}
	if got, want := mapping.SourcesContent[0], sources["/first.go"].text; got != want {
		t.Errorf("source content = %q, want %q", got, want)
	}
}

func TestPublishWasm(t *testing.T) {
	dir := t.TempDir()
	source := filepath.Join(dir, "main.go")
	wasm := filepath.Join(dir, "input.wasm")
	positions := filepath.Join(dir, "positions.json")
	output := filepath.Join(dir, "ispx-debug.wasm")
	header := []byte{0, 'a', 's', 'm', 1, 0, 0, 0}
	writeTestFile(t, source, []byte("package main\n"))
	writeTestFile(t, wasm, header)
	points, err := json.Marshal([]sourcePoint{{Offset: 8, File: source, Line: 1, Column: 1}})
	if err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, positions, points)
	snapshot := map[string]sourceFile{
		source: {name: "go/main.go", text: "package main\n"},
	}

	firstMap, err := publishWasm(output, wasm, positions, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	firstMapData := readTestFile(t, firstMap)
	firstWasm := readTestFile(t, output)
	checkMapReference(t, firstWasm, header, firstMap)

	writeTestFile(t, source, []byte("package main\n\n"))
	if _, err := publishWasm(output, wasm, positions, snapshot); err == nil {
		t.Fatal("published a source map after its source changed")
	}
	if got := readTestFile(t, output); !bytes.Equal(got, firstWasm) {
		t.Fatal("the prior Wasm changed when publication failed")
	}

	snapshot[source] = sourceFile{name: "go/main.go", text: "package main\n\n"}
	nextMap, err := publishWasm(output, wasm, positions, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	if nextMap == firstMap {
		t.Fatal("distinct source content reused the same map name")
	}
	checkMapReference(t, readTestFile(t, output), header, nextMap)
	if got := readTestFile(t, firstMap); !bytes.Equal(got, firstMapData) {
		t.Fatal("the old source map changed after publishing a new Wasm")
	}
}

func checkMapReference(t *testing.T, wasm, header []byte, mapPath string) {
	t.Helper()
	if !bytes.HasPrefix(wasm, header) {
		t.Fatal("source map attachment changed the Wasm prefix")
	}
	section := wasm[len(header):]
	if len(section) == 0 || section[0] != 0 {
		t.Fatal("expected a custom Wasm section")
	}
	length, size := binary.Uvarint(section[1:])
	if size <= 0 || int(length) != len(section)-1-size {
		t.Fatal("invalid Wasm section length")
	}
	section = section[1+size:]
	length, size = binary.Uvarint(section)
	if size <= 0 || int(length) > len(section)-size || string(section[size:size+int(length)]) != "sourceMappingURL" {
		t.Fatal("expected a sourceMappingURL section")
	}
	section = section[size+int(length):]
	length, size = binary.Uvarint(section)
	if size <= 0 || int(length) != len(section)-size || string(section[size:]) != filepath.Base(mapPath) {
		t.Fatal("Wasm does not reference the published map")
	}
}

func readTestFile(t *testing.T, filename string) []byte {
	t.Helper()
	data, err := os.ReadFile(filename)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func writeTestFile(t *testing.T, filename string, data []byte) {
	t.Helper()
	if err := os.WriteFile(filename, data, 0o600); err != nil {
		t.Fatal(err)
	}
}

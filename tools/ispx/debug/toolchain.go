package main

import (
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// debugGoVersion pins the assembler and linker source used by the overlays.
const debugGoVersion = "go1.26.5"

// assemblerPositions provides the position recorder for the patched assembler.
//
//go:embed toolchain/positions.go.txt
var assemblerPositions []byte

// linkerPositions provides the position writer for the patched linker.
//
//go:embed toolchain/link.go.txt
var linkerPositions []byte

// assemblerSource is the Go Wasm assembler to instrument.
const assemblerSource = "cmd/internal/obj/wasm/wasmobj.go"

// linkerSource is the Go Wasm linker to instrument.
const linkerSource = "cmd/link/internal/wasm/asm.go"

// goToolchain contains the Go distribution and native architecture for the debug build.
type goToolchain struct {
	GOROOT     string
	GOHOSTOS   string
	GOHOSTARCH string
	GOVERSION  string
}

// resolveToolchain locates the pinned toolchain through Go's toolchain selection.
func resolveToolchain() (goToolchain, error) {
	cmd := exec.Command("go", "env", "-json", "GOROOT", "GOHOSTOS", "GOHOSTARCH", "GOVERSION")
	cmd.Env = append(os.Environ(), "GOTOOLCHAIN="+debugGoVersion, "GOFLAGS=", "GOWORK=off")
	cmd.Stderr = os.Stderr
	data, err := cmd.Output()
	if err != nil {
		return goToolchain{}, err
	}
	var toolchain goToolchain
	if err := json.Unmarshal(data, &toolchain); err != nil {
		return goToolchain{}, err
	}
	if toolchain.GOVERSION != debugGoVersion {
		return goToolchain{}, fmt.Errorf("expected %s, got %s", debugGoVersion, toolchain.GOVERSION)
	}
	return toolchain, nil
}

// command starts the pinned Go executable with a fixed set of build settings.
func (t goToolchain) command(goos, goarch string, args ...string) *exec.Cmd {
	cmd := exec.Command(filepath.Join(t.GOROOT, "bin", "go"), args...)
	cmd.Env = append(os.Environ(), "GOROOT="+t.GOROOT, "GOTOOLCHAIN=local", "GOWORK=off", "GOFLAGS=",
		"GOOS="+goos, "GOARCH="+goarch, "CGO_ENABLED=0")
	return cmd
}

// buildTools builds temporary native compiler and linker executables with the debug overlays.
func (t goToolchain) buildTools(dir string) (string, error) {
	replace := make(map[string]string)
	overlay := func(source string, data []byte) error {
		replacement := filepath.Join(dir, filepath.Base(source))
		if err := os.WriteFile(replacement, data, 0o600); err != nil {
			return err
		}
		replace[filepath.Join(t.GOROOT, "src", source)] = replacement
		return nil
	}

	assembler, err := patchSource(filepath.Join(t.GOROOT, "src", assemblerSource), assemblerEdits)
	if err != nil {
		return "", err
	}
	linker, err := patchSource(filepath.Join(t.GOROOT, "src", linkerSource), linkerEdits)
	if err != nil {
		return "", err
	}
	for source, data := range map[string][]byte{
		assemblerSource: assembler,
		linkerSource:    linker,
		"cmd/internal/obj/wasm/ispx_assembler_debug.go": assemblerPositions,
		"cmd/link/internal/wasm/ispx_linker_debug.go":   linkerPositions,
	} {
		if err := overlay(source, data); err != nil {
			return "", err
		}
	}

	data, err := json.Marshal(struct{ Replace map[string]string }{Replace: replace})
	if err != nil {
		return "", err
	}
	overlayPath := filepath.Join(dir, "overlay.json")
	if err := os.WriteFile(overlayPath, data, 0o600); err != nil {
		return "", err
	}

	binDir := filepath.Join(dir, "bin")
	if err := os.Mkdir(binDir, 0o700); err != nil {
		return "", err
	}
	cmd := t.command(t.GOHOSTOS, t.GOHOSTARCH,
		"build", "-trimpath", "-overlay", overlayPath, "-o", binDir, "cmd/compile", "cmd/link")
	// Go disallows overlays under GOMODCACHE even when the toolchain lives there.
	// Building the standard tools needs no module cache.
	cmd.Env = append(cmd.Env, "GOMODCACHE="+filepath.Join(dir, "modcache"))
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("build Go debug tools: %w", err)
	}

	// Include the overlay sources and package selection in the tools' cache IDs.
	hash := sha256.New()
	for _, contents := range [][]byte{assembler, linker, assemblerPositions, linkerPositions, []byte(strings.Join(debugPackages, ","))} {
		hash.Write(contents)
	}
	return fmt.Sprintf("%x", hash.Sum(nil)), nil
}

// sourceEdit replaces one uniquely identified snippet in a pinned Go source file.
type sourceEdit struct {
	before string
	after  string
}

// patchSource applies exact edits to the Go distribution without changing it on disk.
func patchSource(filename string, edits []sourceEdit) ([]byte, error) {
	data, err := os.ReadFile(filename)
	if err != nil {
		return nil, err
	}
	source := string(data)
	for _, edit := range edits {
		if strings.Count(source, edit.before) != 1 {
			return nil, fmt.Errorf("cannot apply ispx debug overlay to %s: expected %q once", filename, edit.before)
		}
		source = strings.Replace(source, edit.before, edit.after, 1)
	}
	return []byte(source), nil
}

// assemblerEdits record offsets as the assembler emits each instruction.
var assemblerEdits = []sourceEdit{
	{
		before: "for p := s.Func().Text; p != nil; p = p.Link {\n\t\tswitch p.As {\n\t\tcase AGet:",
		after: `var debug ispxPositions
	recordPositions := ispxDebugPackage()
	for p := s.Func().Text; p != nil; p = p.Link {
		if recordPositions {
			debug.mark(w.Len(), ctxt.InnermostPos(p.Pos))
		}
		switch p.As {
		case AGet:`,
	},
	{
		before: "s.P = w.Bytes()",
		after: `if recordPositions {
		debug.finish(w)
	}
	s.P = w.Bytes()`,
	},
}

// linkerEdits relocate the source offsets and add the final function body offsets.
var linkerEdits = []sourceEdit{
	{
		before: "Code   []byte\n}",
		after:  "Code   []byte\n\tSourcePositions []wasm.ISPXSourcePoint\n}",
	},
	{
		before: "wfn := new(bytes.Buffer)",
		after:  "wfn := new(bytes.Buffer)\n\t\tvar positions []wasm.ISPXSourcePoint",
	},
	{
		before: "P := ldr.Data(fn)\n\t\t\toff := int32(0)",
		after: `var P []byte
			P, positions = wasm.SplitISPXPositions(ldr.Data(fn))
			nextPosition, relocBytes := 0, 0
			off := int32(0)`,
	},
	{
		before: "switch r.Type() {\n\t\t\t\tcase objabi.R_ADDR:",
		after: `for nextPosition < len(positions) && positions[nextPosition].Offset < int(off) {
					positions[nextPosition].Offset += relocBytes
					nextPosition++
				}
				before := wfn.Len()
				switch r.Type() {
				case objabi.R_ADDR:`,
	},
	{
		before: "\n\t\t\t}\n\t\t\twfn.Write(P[off:])",
		after: `
				relocBytes += wfn.Len() - before
			}
			for ; nextPosition < len(positions); nextPosition++ {
				positions[nextPosition].Offset += relocBytes
			}
			wfn.Write(P[off:])`,
	},
	{
		before: "Code: wfn.Bytes()}",
		after:  "Code: wfn.Bytes(), SourcePositions: positions}",
	},
	{
		before: "writeUleb128(ctxt.Out, uint64(len(fns))) // number of code entries\n\tfor _, fn := range fns {\n\t\twriteUleb128(ctxt.Out, uint64(len(fn.Code)))\n\t\tctxt.Out.Write(fn.Code)\n\t}",
		after: `writeUleb128(ctxt.Out, uint64(len(fns))) // number of code entries
	var positions []wasm.ISPXSourcePoint
	for _, fn := range fns {
		writeUleb128(ctxt.Out, uint64(len(fn.Code)))
		if len(fn.SourcePositions) != 0 {
			start := int(ctxt.Out.Offset())
			for _, position := range fn.SourcePositions {
				position.Offset += start
				positions = append(positions, position)
			}
			// End this mapping before the next function body.
			positions = append(positions, wasm.ISPXSourcePoint{Offset: start + len(fn.Code)})
		}
		ctxt.Out.Write(fn.Code)
	}
	if err := writeISPXPositions(positions); err != nil {
		ld.Exitf("write ispx positions: %v", err)
	}`,
	},
}

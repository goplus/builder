// Command debug builds the ispx host with a WebAssembly source map.
package main

import (
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// debugPackages lists the host packages covered by the source map.
var debugPackages = []string{
	"github.com/goplus/builder/tools/ispx",
	"github.com/goplus/builder/tools/ai",
	"github.com/goplus/builder/tools/ai/wasmtrans",
	"github.com/goplus/spx/v4/pkg/ispx",
	"github.com/goplus/spx/v4",
	"github.com/goplus/ixgo",
}

// main builds ispx or runs a tool for the inner Go build.
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "ispx debug:", err)
		os.Exit(1)
	}
}

// run dispatches the debug build and its Go tool invocations.
func run() error {
	if tools := os.Getenv("ISPX_DEBUG_TOOLS"); tools != "" {
		return runTool(tools, os.Args[1:])
	}
	output := flag.String("o", "ispx-debug.wasm", "debug WebAssembly output path")
	flag.Parse()
	if flag.NArg() != 0 || filepath.Ext(*output) != ".wasm" {
		return fmt.Errorf("usage: go run ./debug [-o path.wasm]")
	}
	file, err := filepath.Abs(*output)
	if err != nil {
		return err
	}
	return buildDebugWasm(file)
}

// buildDebugWasm builds and publishes a Wasm binary and its matching source map.
func buildDebugWasm(output string) error {
	toolchain, err := resolveToolchain()
	if err != nil {
		return err
	}
	dir, err := os.MkdirTemp("", "ispx-debug-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)

	toolID, err := toolchain.buildTools(dir)
	if err != nil {
		return err
	}
	bin := filepath.Join(dir, "bin")
	wrapper, err := os.Executable()
	if err != nil {
		return err
	}
	if err := os.Symlink(wrapper, filepath.Join(bin, "ispx-debug-tool")); err != nil {
		return err
	}

	sources, err := readBuildSources(toolchain)
	if err != nil {
		return err
	}
	wasm := filepath.Join(dir, "ispx.wasm")
	positions := filepath.Join(dir, "positions.json")
	args := []string{"build", "-mod=readonly", "-toolexec=ispx-debug-tool", "-o", wasm}
	for _, pkg := range debugPackages {
		args = append(args, "-gcflags="+pkg+"=-N -l")
	}
	cmd := toolchain.command("js", "wasm", append(args, ".")...)
	cmd.Env = append(cmd.Env,
		"PATH="+bin+string(os.PathListSeparator)+os.Getenv("PATH"),
		"ISPX_DEBUG_TOOLS="+bin,
		"ISPX_DEBUG_TOOL_ID="+toolID,
		"ISPX_DEBUG_PACKAGES="+strings.Join(debugPackages, ","),
		"ISPX_DEBUG_POSITIONS="+positions,
	)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("build debug ispx: %w", err)
	}

	mapFile, err := publishWasm(output, wasm, positions, sources)
	if err != nil {
		return err
	}
	fmt.Printf("Built %s and %s\n", output, mapFile)
	return nil
}

// runTool substitutes the patched compiler and linker and keeps their cache IDs separate from ordinary builds.
func runTool(bin string, args []string) error {
	if len(args) == 0 {
		return fmt.Errorf("missing Go tool path")
	}
	tool := args[0]
	name := filepath.Base(tool)
	switch name {
	case "compile", "link":
		tool = filepath.Join(bin, name)
		if len(args) == 2 && args[1] == "-V=full" {
			cmd := exec.Command(tool, "-V=full")
			cmd.Stderr = os.Stderr
			version, err := cmd.Output()
			if err != nil {
				return err
			}
			fmt.Printf("%s ispx-debug=%s\n", strings.TrimSpace(string(version)), os.Getenv("ISPX_DEBUG_TOOL_ID"))
			return nil
		}
	}
	cmd := exec.Command(tool, args[1:]...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	return cmd.Run()
}

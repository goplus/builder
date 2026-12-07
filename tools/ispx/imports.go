package main

import (
	"fmt"
	"go/token"
	"strconv"
	"strings"

	"github.com/goplus/xgo/parser"
)

//go:generate go tool qexp -skip DefaultTransport,SetDefaultTransport -outdir internal/pkg github.com/goplus/builder/tools/ai

func checkProjectImports(filename string, source []byte) error {
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, filename, source, parser.ImportsOnly)
	if err != nil {
		return err
	}
	for _, spec := range file.Imports {
		path, err := strconv.Unquote(spec.Path.Value)
		if err != nil {
			return err
		}
		switch {
		case path == "unsafe", path == "syscall", path == "syscall/js", path == "net",
			path == "net/http", strings.HasPrefix(path, "net/http/"),
			path == "net/rpc", strings.HasPrefix(path, "net/rpc/"):
			return fmt.Errorf("%s: package %q is unavailable in XBuilder games", fset.Position(spec.Pos()), path)
		}
	}
	return nil
}

//go:build js && wasm

package main

//go:generate go tool qexp -outdir internal/pkg github.com/goplus/builder/tools/ai

// Embedded extension packages for the WebAssembly ispx runtime.
import (
	_ "github.com/goplus/builder/tools/ispx/internal/pkg/github.com/goplus/builder/tools/ai"

	// Keep HTTP-based gameplay working in existing projects. The Builder API requires
	// explicit bearer tokens for authentication, reducing cookie-based CSRF risk.
	_ "github.com/goplus/ixgo/pkg/net/http"
)

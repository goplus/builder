// Package projectspec exposes the JSON schemas for XBuilder projects.
package projectspec

import "embed"

// Schemas contains the schema documents under their spec-relative paths.
//
//go:embed */*.schema.json
var Schemas embed.FS

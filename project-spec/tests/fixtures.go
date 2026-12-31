// Package tests provides shared inputs and expected outputs for project readers and writers.
package tests

import "embed"

// Fixtures lets external test suites load the same cases without shipping them in applications.
//
//go:embed *.json
var Fixtures embed.FS

// Package runstate keeps string entries for a project across its runs.
//
// Entries belong to whatever is being run, such as a project or a course, and
// the host decides that. Project code only reads and writes its own entries.
package runstate

import "github.com/goplus/builder/tools/runstate/store"

// GopPackage indicates that this package is a XGo package.
const GopPackage = true

// Get returns the value stored under key, and whether there is one.
func Get(key string) (value string, ok bool) {
	return store.Current().Get(key)
}

// Set stores value under key, replacing any previous value.
//
// It fails when the run has no storage, or when the entries of the run would
// exceed the storage limit.
func Set(key, value string) error {
	return store.Current().Set(key, value)
}

// Delete removes the value stored under key, if any.
func Delete(key string) {
	store.Current().Delete(key)
}

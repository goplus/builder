// Package runstate keeps string entries across runs.
//
// The host decides what entries belong to, such as the project or the course
// being run, where they are kept and how much may be kept. Builder keeps them in
// the session storage of the browser tab, so they last across runs and reloads
// of the tab, not into another tab. Project code only reads and writes its own
// entries.
package runstate

import "github.com/goplus/builder/tools/runstate/store"

// GopPackage indicates that this package is a XGo package.
const GopPackage = true

var (
	// ErrUnavailable is returned by [Set] when the run has no storage.
	ErrUnavailable = store.ErrUnavailable
	// ErrLimitExceeded is returned by [Set] when the entries of the run would
	// exceed the host's limit.
	ErrLimitExceeded = store.ErrLimitExceeded
)

// Get returns the value stored under key, and whether there is one. There is
// none when the run has no storage.
func Get(key string) (value string, ok bool) {
	return store.Current().Get(key)
}

// Set stores value under key, replacing any previous value.
//
// It fails with [ErrUnavailable] when the run has no storage, with
// [ErrLimitExceeded] when the entries of the run would exceed the host's limit,
// and with another error when the storage refuses the write. A failed write
// leaves the previous value in place.
func Set(key, value string) error {
	return store.Current().Set(key, value)
}

// Delete removes the value stored under key, if any.
func Delete(key string) {
	store.Current().Delete(key)
}

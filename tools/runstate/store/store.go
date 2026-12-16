// Package store holds the storage behind package runstate.
//
// Runtimes replace the storage with [Use]. It is a separate package so that
// project code, which can import runstate, cannot replace it.
package store

import (
	"errors"
	"sync"
)

// Store keeps the entries of one run.
type Store interface {
	Get(key string) (value string, ok bool)
	Set(key, value string) error
	Delete(key string)
}

// ErrUnavailable is returned by [Unavailable] on every write.
var ErrUnavailable = errors.New("runstate: storage is not available for this run")

// ErrLimitExceeded is returned by a [Store] when a write would take its entries
// beyond its limit.
var ErrLimitExceeded = errors.New("runstate: storage limit exceeded")

var (
	mu      sync.Mutex
	current Store = NewMemory()
)

// Current returns the storage in use.
func Current() Store {
	mu.Lock()
	defer mu.Unlock()
	return current
}

// Use replaces the storage in use.
func Use(s Store) {
	if s == nil {
		panic("store: nil Store")
	}
	mu.Lock()
	defer mu.Unlock()
	current = s
}

// Unavailable stores nothing: reads find nothing and writes fail with
// [ErrUnavailable].
var Unavailable Store = unavailable{}

type unavailable struct{}

func (unavailable) Get(string) (string, bool) { return "", false }
func (unavailable) Set(string, string) error  { return ErrUnavailable }
func (unavailable) Delete(string)             {}

// NewMemory returns an empty storage that keeps entries in memory, without a
// limit.
func NewMemory() Store {
	return &memory{entries: make(map[string]string)}
}

type memory struct {
	mu      sync.Mutex
	entries map[string]string
}

func (m *memory) Get(key string) (string, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	value, ok := m.entries[key]
	return value, ok
}

func (m *memory) Set(key, value string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.entries[key] = value
	return nil
}

func (m *memory) Delete(key string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.entries, key)
}

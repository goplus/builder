package main

import (
	"errors"
	"net/url"
	"strings"
	"sync"

	"github.com/goplus/builder/tools/runstate/store"
)

const (
	runStateKeyPrefix = "builder-run-state:"
	// runStateLimit is the most bytes of keys and values one run identity may keep.
	runStateLimit = 64 << 10
)

var errRunStateLimit = errors.New("runstate: storage limit exceeded")

// webStorage is the part of the Web Storage API that [runStateStore] uses.
type webStorage interface {
	Length() int
	Key(index int) (key string, ok bool)
	GetItem(key string) (value string, ok bool)
	SetItem(key, value string) error
	RemoveItem(key string)
}

// runStateStore keeps the entries of one run identity in web storage, under
// keys that no other run identity can address.
type runStateStore struct {
	mu      sync.Mutex
	storage webStorage
	prefix  string
}

var _ store.Store = (*runStateStore)(nil)

func newRunStateStore(storage webStorage, identity string) *runStateStore {
	return &runStateStore{
		storage: storage,
		prefix:  runStateKeyPrefix + url.QueryEscape(identity) + ":",
	}
}

func (s *runStateStore) itemKey(key string) string {
	return s.prefix + url.QueryEscape(key)
}

func (s *runStateStore) Get(key string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.storage.GetItem(s.itemKey(key))
}

func (s *runStateStore) Set(key, value string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	itemKey := s.itemKey(key)
	size := len(itemKey) - len(s.prefix) + len(value)
	for i := range s.storage.Length() {
		other, ok := s.storage.Key(i)
		if !ok || other == itemKey || !strings.HasPrefix(other, s.prefix) {
			continue
		}
		if otherValue, ok := s.storage.GetItem(other); ok {
			size += len(other) - len(s.prefix) + len(otherValue)
		}
	}
	if size > runStateLimit {
		return errRunStateLimit
	}
	return s.storage.SetItem(itemKey, value)
}

func (s *runStateStore) Delete(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.storage.RemoveItem(s.itemKey(key))
}

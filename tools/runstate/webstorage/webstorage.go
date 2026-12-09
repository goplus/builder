// Package webstorage keeps the entries of package runstate in web storage.
package webstorage

import (
	"net/url"
	"strings"
	"sync"

	"github.com/goplus/builder/tools/runstate/store"
)

const (
	keyPrefix = "builder-run-state:"
	// Limit is the most bytes the entries of one project may take, counting the
	// escaped key and the value of each entry.
	Limit = 64 << 10
)

// Storage is the part of the Web Storage API that [New] uses.
type Storage interface {
	Length() int
	Key(index int) (key string, ok bool)
	GetItem(key string) (value string, ok bool)
	SetItem(key, value string) error
	RemoveItem(key string)
}

// webStore keeps the entries of one project in web storage, under keys that no
// other project can address.
type webStore struct {
	mu      sync.Mutex
	storage Storage
	prefix  string
}

// New returns a store that keeps the entries of the project identified by
// projectKey in storage, up to [Limit].
func New(storage Storage, projectKey string) store.Store {
	return &webStore{
		storage: storage,
		prefix:  keyPrefix + url.QueryEscape(projectKey) + ":",
	}
}

func (s *webStore) itemKey(key string) string {
	return s.prefix + url.QueryEscape(key)
}

func (s *webStore) Get(key string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.storage.GetItem(s.itemKey(key))
}

func (s *webStore) Set(key, value string) error {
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
	if size > Limit {
		return store.ErrLimitExceeded
	}
	return s.storage.SetItem(itemKey, value)
}

func (s *webStore) Delete(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.storage.RemoveItem(s.itemKey(key))
}

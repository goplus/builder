package main

import (
	"errors"
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/goplus/builder/tools/runstate/store"
)

// fakeStorage keeps items in insertion order, like browsers do for Storage.key.
type fakeStorage struct {
	keys  []string
	items map[string]string
}

func newFakeStorage() *fakeStorage {
	return &fakeStorage{items: make(map[string]string)}
}

func (s *fakeStorage) Length() int { return len(s.keys) }

func (s *fakeStorage) Key(index int) (string, bool) {
	if index < 0 || index >= len(s.keys) {
		return "", false
	}
	return s.keys[index], true
}

func (s *fakeStorage) GetItem(key string) (string, bool) {
	value, ok := s.items[key]
	return value, ok
}

func (s *fakeStorage) SetItem(key, value string) error {
	if _, ok := s.items[key]; !ok {
		s.keys = append(s.keys, key)
	}
	s.items[key] = value
	return nil
}

func (s *fakeStorage) RemoveItem(key string) {
	if _, ok := s.items[key]; !ok {
		return
	}
	delete(s.items, key)
	s.keys = slices.DeleteFunc(s.keys, func(k string) bool { return k == key })
}

func mustSet(t *testing.T, s *runStateStore, key, value string) {
	t.Helper()
	if err := s.Set(key, value); err != nil {
		t.Fatalf("Set(%q): %v", key, err)
	}
}

func TestRunStateStoreEntries(t *testing.T) {
	storage := newFakeStorage()
	s := newRunStateStore(storage, "course:42")

	mustSet(t, s, "maturity", "true")
	if value, ok := s.Get("maturity"); !ok || value != "true" {
		t.Fatalf("Get = %q, %v; want %q, true", value, ok, "true")
	}
	if got := slices.Collect(maps.Keys(storage.items)); len(got) != 1 || !strings.HasPrefix(got[0], runStateKeyPrefix) {
		t.Fatalf("storage keys = %q; want one key starting with %q", got, runStateKeyPrefix)
	}

	s.Delete("maturity")
	if _, ok := s.Get("maturity"); ok {
		t.Fatal("Get found a deleted entry")
	}
	if storage.Length() != 0 {
		t.Fatalf("storage keeps %d items after Delete", storage.Length())
	}
}

func TestRunStateStoreIsolation(t *testing.T) {
	storage := newFakeStorage()
	storage.SetItem("builder-copilot-session", "session")
	course := newRunStateStore(storage, "course:42")
	project := newRunStateStore(storage, "project:42")

	mustSet(t, course, "seen", "course")
	mustSet(t, project, "seen", "project")
	if value, _ := course.Get("seen"); value != "course" {
		t.Fatalf("course entry = %q, want %q", value, "course")
	}
	if value, _ := project.Get("seen"); value != "project" {
		t.Fatalf("project entry = %q, want %q", value, "project")
	}

	project.Delete("seen")
	if value, _ := course.Get("seen"); value != "course" {
		t.Fatalf("course entry after deleting the project entry = %q, want %q", value, "course")
	}
	if _, ok := course.Get("builder-copilot-session"); ok {
		t.Fatal("run state reached an item outside its identity")
	}
}

func TestRunStateStoreKeysCannotCrossIdentities(t *testing.T) {
	storage := newFakeStorage()
	outer := newRunStateStore(storage, "a")
	inner := newRunStateStore(storage, "a:b")

	mustSet(t, inner, "c", "inner")
	if _, ok := outer.Get("b:c"); ok {
		t.Fatal("a key of one identity addressed an entry of another")
	}
	mustSet(t, outer, "b:c", "outer")
	if value, _ := inner.Get("c"); value != "inner" {
		t.Fatalf("inner entry = %q, want %q", value, "inner")
	}
}

func TestRunStateStoreLimit(t *testing.T) {
	storage := newFakeStorage()
	s := newRunStateStore(storage, "course:42")
	other := newRunStateStore(storage, "course:43")
	mustSet(t, other, "big", strings.Repeat("x", runStateLimit-3))

	mustSet(t, s, "big", strings.Repeat("x", runStateLimit-3))
	mustSet(t, s, "big", strings.Repeat("y", runStateLimit-3))
	if err := s.Set("more", "x"); !errors.Is(err, store.ErrLimitExceeded) {
		t.Fatalf("Set beyond the limit: error = %v; want %v", err, store.ErrLimitExceeded)
	}
	if _, ok := s.Get("more"); ok {
		t.Fatal("an entry beyond the limit was stored")
	}

	s.Delete("big")
	mustSet(t, s, "more", "x")
}

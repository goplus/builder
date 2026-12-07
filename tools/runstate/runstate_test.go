package runstate

import (
	"errors"
	"testing"

	"github.com/goplus/builder/tools/runstate/store"
)

func useStore(t *testing.T, s store.Store) {
	t.Helper()
	previous := store.Current()
	store.Use(s)
	t.Cleanup(func() { store.Use(previous) })
}

func TestEntries(t *testing.T) {
	useStore(t, store.NewMemory())

	if _, ok := Get("seen"); ok {
		t.Fatal("Get found an entry in empty storage")
	}
	if err := Set("seen", "true"); err != nil {
		t.Fatalf("Set: %v", err)
	}
	if value, ok := Get("seen"); !ok || value != "true" {
		t.Fatalf("Get = %q, %v; want %q, true", value, ok, "true")
	}
	if err := Set("seen", ""); err != nil {
		t.Fatalf("Set: %v", err)
	}
	if value, ok := Get("seen"); !ok || value != "" {
		t.Fatalf("Get = %q, %v; want empty value, true", value, ok)
	}
	Delete("seen")
	if _, ok := Get("seen"); ok {
		t.Fatal("Get found a deleted entry")
	}
	Delete("seen")
}

func TestUnavailable(t *testing.T) {
	useStore(t, store.Unavailable)

	if err := Set("seen", "true"); !errors.Is(err, store.ErrUnavailable) {
		t.Fatalf("Set error = %v; want %v", err, store.ErrUnavailable)
	}
	if _, ok := Get("seen"); ok {
		t.Fatal("Get found an entry without storage")
	}
	Delete("seen")
}

func TestUseReplacesStorage(t *testing.T) {
	first := store.NewMemory()
	useStore(t, first)
	if err := Set("seen", "first"); err != nil {
		t.Fatalf("Set: %v", err)
	}

	useStore(t, store.NewMemory())
	if _, ok := Get("seen"); ok {
		t.Fatal("Get found an entry of the replaced storage")
	}
	if value, ok := first.Get("seen"); !ok || value != "first" {
		t.Fatalf("replaced storage lost its entry: %q, %v", value, ok)
	}
}

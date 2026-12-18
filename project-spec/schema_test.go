package projectspec_test

import (
	"encoding/json"
	"io/fs"
	"testing"

	"github.com/goplus/builder/project-spec"
	"github.com/goplus/builder/project-spec/tests"
	"github.com/santhosh-tekuri/jsonschema/v6"
)

func TestSchemas(t *testing.T) {
	c := jsonschema.NewCompiler()
	c.UseLoader(jsonschema.SchemeURLLoader{})
	documents := map[string]string{}
	paths, err := fs.Glob(projectspec.Schemas, "*/*.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range paths {
		data, err := projectspec.Schemas.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var doc map[string]any
		if err := json.Unmarshal(data, &doc); err != nil {
			t.Fatal(err)
		}
		id, ok := doc["$id"].(string)
		if !ok {
			t.Fatalf("%s: missing $id", path)
		}
		if err := c.AddResource(id, doc); err != nil {
			t.Fatal(err)
		}
		documents[path] = id
	}
	schemas := map[string]*jsonschema.Schema{}
	for path, id := range documents {
		schema, err := c.Compile(id)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		schemas[path] = schema
	}

	type testCase struct {
		Schema string
		Value  any
		Valid  bool
	}
	var cases []testCase
	data, err := tests.Fixtures.ReadFile("cases.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}

	var fixture struct {
		Guided     struct{ Config any }
		Playground struct{ Config, EmbeddedMetadata, Video any }
		Game       struct{ ExampleStage, ExpectedSprite any }
	}
	data, err = tests.Fixtures.ReadFile("roundtrip.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	for name, value := range map[string]any{
		"storage/builder-meta":    fixture.Playground.EmbeddedMetadata,
		"guided-lesson/index":     fixture.Guided.Config,
		"playground-lesson/index": fixture.Playground.Config,
		"playground-lesson/video": fixture.Playground.Video,
		"game/index":              fixture.Game.ExampleStage,
		"game/sprite":             fixture.Game.ExpectedSprite,
	} {
		cases = append(cases, testCase{Schema: name, Value: value, Valid: true})
	}
	for _, tc := range cases {
		t.Run(tc.Schema, func(t *testing.T) {
			schema := schemas[tc.Schema+".schema.json"]
			if schema == nil {
				t.Fatal("missing schema")
			}
			if err := schema.Validate(tc.Value); (err == nil) != tc.Valid {
				t.Errorf("want valid=%v, got %v", tc.Valid, err)
			}
		})
	}
}

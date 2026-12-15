package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"strings"
	"testing"
)

func prepare(z *zip.Reader) ([]byte, []byte, assets, error) {
	return (scratchInput{archive: z}).prepare()
}

func testArchive(t *testing.T, pairs ...string) *zip.Reader {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for i := 0; i < len(pairs); i += 2 {
		f, err := w.Create(pairs[i])
		if err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(f, pairs[i+1]); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return openTestArchive(t, b.Bytes())
}

func openTestArchive(t *testing.T, data []byte) *zip.Reader {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	return z
}

func serverReply(t *testing.T, extras ...string) *zip.Reader {
	t.Helper()
	return testArchive(t, append([]string{"main.spx", "onStart {}", "assets/index.json", "{}"}, extras...)...)
}

func TestScratch3(t *testing.T) {
	var pngData bytes.Buffer
	if err := png.Encode(&pngData, image.NewRGBA(image.Rect(0, 0, 2, 3))); err != nil {
		t.Fatal(err)
	}
	const src = `{ "targets": [
  {"isStage":true,"costumes":[{"md5ext":"sky.jpg","dataFormat":"jpg"}]},
  {"blocks":{"z":{},"a":{}},"costumes":[{"md5ext":"sky.jpg"}],"sounds":[{"md5ext":"drum.wav"}]}
 ] }`
	z := testArchive(t, "project.json", src, "sky.jpg", pngData.String(), "drum.wav", "ID3secret media", "unused.svg", "invalid")
	project, manifest, local, err := prepare(z)
	if err != nil {
		t.Fatal(err)
	}
	if string(project) != src || len(local) != 2 || string(manifest) != `{"assets":{"drum.wav":{"format":"mp3"},"sky.jpg":{"format":"png","width":2,"height":3}}}` {
		t.Fatalf("unexpected request %s %s", project, manifest)
	}
	const refs = `{"assets":{"assets/background.png":"sky.jpg","assets/sprites/Actor/sky.png":"sky.jpg","assets/sounds/drum/drum.mp3":"drum.wav"}}`
	partial := serverReply(t, manifestPath, refs, "assets/sounds/drum/index.json", "{}", "assets/sounds/drum/index.json", "{}", "assets/fonts/font.ttf", "font")
	var output bytes.Buffer
	if err := local.assemble(partial, &output); err != nil {
		t.Fatal(err)
	}
	files, err := index(openTestArchive(t, output.Bytes()), false)
	if err != nil {
		t.Fatal(err)
	}
	if files[manifestPath] != nil || len(files) != 7 {
		t.Fatalf("wrong XBP contents %v", files)
	}
	for name, want := range map[string]string{
		"assets/background.png": pngData.String(), "assets/sprites/Actor/sky.png": pngData.String(),
		"assets/sounds/drum/drum.mp3": "ID3secret media", "assets/fonts/font.ttf": "font", "main.spx": "onStart {}",
	} {
		f := files[name]
		if f == nil || f.Method != zip.Deflate {
			t.Fatalf("expected original compressed entry %q", name)
		}
		got, err := readEntry(f, maxExpanded)
		if err != nil || string(got) != want {
			t.Errorf("%s: data mismatch, error %v", name, err)
		}
	}
}

func TestScratch2(t *testing.T) {
	const src = `{"objName":"Stage","costumes":[{"baseLayerID":3,"baseLayerMD5":"sky.svg"}],
 "children":[{"objName":"Cat","costumes":[{"baseLayerID":9,"baseLayerMD5":"cat.svg"}],
 "sounds":[{"soundID":0,"md5":"drum.mp3"}]}]}`
	const svg = `<svg width="480" height="360"><g transform="translate(10 20)"><path stroke-width="2" d="M 0 0 C 0 8 12 8 12 0 Z"/></g></svg>`
	z := testArchive(t, "project.json", src, "3.svg", svg, "sky.svg", "bad", "cat.svg", svg, "0.mp3", "ID3hello")
	_, manifest, local, err := prepare(z)
	if err != nil {
		t.Fatal(err)
	}
	var m struct{ Assets map[string]metadata }
	if err := json.Unmarshal(manifest, &m); err != nil {
		t.Fatal(err)
	}
	if m.Assets["3.svg"].OffsetX != 9 || m.Assets["cat.svg"].OffsetY != 19 || m.Assets["0.mp3"].Format != "mp3" || len(local) != 3 {
		t.Fatal(string(manifest))
	}
	const refs = `{"assets":{"assets/sky.svg":"3.svg","assets/cat.svg":"cat.svg","assets/music.mp3":"0.mp3"}}`
	var output bytes.Buffer
	if err := local.assemble(serverReply(t, manifestPath, refs), &output); err != nil {
		t.Fatal(err)
	}
	files, err := index(openTestArchive(t, output.Bytes()), false)
	if err != nil {
		t.Fatal(err)
	}
	got, err := readEntry(files["assets/sky.svg"], maxJSON)
	if err != nil || !strings.Contains(string(got), `viewBox="9 19 14 8"`) {
		t.Fatalf("bad normalized path %s %v", got, err)
	}
}

func TestInvalidProject(t *testing.T) {
	for _, z := range []*zip.Reader{
		testArchive(t, "test", "no project"),
		testArchive(t, "project.json", "{"),
		testArchive(t, "project.json", "{}"),
		testArchive(t, "project.json", "{}", "project.json", "{}"),
		testArchive(t, "project.json", `{"targets":[{"costumes":[{"md5ext":"missing.png"}]}]}`),
		testArchive(t, "project.json", `{"targets":[{"sounds":[{"md5ext":"sound.bin"}]}]}`, "sound.bin", "unknown"),
		testArchive(t, "project.json", `{"objName":"Stage"}`, "../test", ""),
	} {
		if _, _, _, err := prepare(z); err == nil {
			t.Error("accepted invalid project")
		}
	}
	z := testArchive(t, "project.json", `{"objName":"Stage"}`)
	z.File[0].UncompressedSize64 = maxJSON + 1
	if _, _, _, err := prepare(z); err == nil {
		t.Error("accepted oversized JSON")
	}
	z.File[0].UncompressedSize64 = maxExpanded + 1
	if _, err := index(z, false); err == nil {
		t.Error("accepted oversized archive")
	}
}

func TestBadMappings(t *testing.T) {
	local := assets{"a": {normalized: []byte("a")}, "b": {normalized: []byte("b")}}
	for _, refs := range []string{
		"{", `{}`, `{"assets":null}`, `{"assets":{}}`,
		`{"assets":{"assets/a":"a"}}`,
		`{"assets":{"assets/a":"a","assets/b":"missing"}}`,
		`{"assets":{"assets/a":"a","assets/a":"b"}}`,
		`{"assets":{"assets/../a":"a","assets/b":"b"}}`,
		`{"assets":{"assets/a":"a","assets/index.json":"b"}}`,
		`{"assets":{"assets/a":"a","assets/b":123}}`,
	} {
		if err := local.assemble(serverReply(t, manifestPath, refs), io.Discard); err == nil {
			t.Errorf("accepted %s", refs)
		}
	}
	for _, z := range []*zip.Reader{
		testArchive(t, "main.spx", ""),
		serverReply(t, manifestPath, "{}", manifestPath, "{}"),
		serverReply(t, "assets/sounds/beep/index.json", "x", "assets/sounds/beep/index.json", "y"),
	} {
		if err := (assets{}).assemble(z, io.Discard); err == nil {
			t.Error("accepted invalid XBP")
		}
	}
}

func TestNoMediaAndDuplicateSprite(t *testing.T) {
	_, manifest, local, err := prepare(testArchive(t, "project.json", `{"targets":[{"isStage":true}]}`))
	if err != nil || string(manifest) != `{"assets":{}}` {
		t.Fatalf("empty manifest %s %v", manifest, err)
	}
	var b bytes.Buffer
	if err := local.assemble(serverReply(t, "Actor.spx", "first", "Actor.spx", "last"), &b); err != nil {
		t.Fatal(err)
	}
	files, err := index(openTestArchive(t, b.Bytes()), false)
	if err != nil {
		t.Fatal(err)
	}
	got, err := readEntry(files["Actor.spx"], maxJSON)
	if err != nil || string(got) != "last" {
		t.Fatal("wrong duplicate sprite resolution")
	}
}

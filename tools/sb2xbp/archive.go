// Package main prepares Scratch media and completes a server-generated XBP.
// No block translation or type inference runs in the browser.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"path"
	"slices"
	"strconv"
	"strings"
)

const (
	manifestPath = "asset-manifest.json"
	maxJSON      = 32 << 20 // Combined decoded request limit on the conversion endpoint.
	maxExpanded  = 1 << 30
	maxEntries   = 50000
)

type metadata struct {
	Format  string   `json:"format"`
	Width   int      `json:"width,omitempty"`
	Height  int      `json:"height,omitempty"`
	OffsetX float64  `json:"viewBoxOffsetX,omitempty"`
	OffsetY float64  `json:"viewBoxOffsetY,omitempty"`
	Fonts   []string `json:"fonts,omitempty"`
	Rate    int      `json:"rate,omitempty"`
	Samples int      `json:"sampleCount,omitempty"`
}

type preparedAsset struct {
	original   *zip.File
	normalized []byte // nil keeps the original compressed entry
}

type assets map[string]preparedAsset

func index(z *zip.Reader, partial bool) (map[string]*zip.File, error) {
	if len(z.File) > maxEntries {
		return nil, errors.New("too many ZIP entries")
	}
	files := make(map[string]*zip.File)
	var size uint64
	for _, f := range z.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if !fs.ValidPath(f.Name) || strings.ContainsAny(f.Name, "\\:\x00") || f.Name == "." {
			return nil, fmt.Errorf("invalid ZIP entry %q", f.Name)
		}
		if f.Flags&1 != 0 || (f.Method != zip.Store && f.Method != zip.Deflate) {
			return nil, fmt.Errorf("unsupported ZIP entry %q", f.Name)
		}
		if f.UncompressedSize64 > maxExpanded-size || f.CompressedSize64 > maxExpanded {
			return nil, errors.New("ZIP exceeds local size limit")
		}
		size += f.UncompressedSize64
		// Multiple sprites can share a sound. The converter then emits its
		// index.json more than once. Never accept conflicting definitions.
		if prior := files[f.Name]; prior != nil {
			// For duplicate sprite names, match Builder's last-entry-wins
			// behavior for the generated script and sprite configuration.
			script := !strings.Contains(f.Name, "/") && strings.HasSuffix(f.Name, ".spx") && f.Name != "main.spx"
			sprite := strings.HasPrefix(f.Name, "assets/sprites/") && strings.HasSuffix(f.Name, "/index.json")
			sharedSound := strings.HasPrefix(f.Name, "assets/sounds/") && strings.HasSuffix(f.Name, "/index.json")
			if !partial || !(script || sprite || sharedSound && sameSoundConfig(prior, f)) {
				return nil, fmt.Errorf("duplicate ZIP entry %q", f.Name)
			}
		}
		files[f.Name] = f
	}
	return files, nil
}

func sameSoundConfig(a, b *zip.File) bool {
	if a.CRC32 != b.CRC32 || a.UncompressedSize64 != b.UncompressedSize64 {
		return false
	}
	x, err1 := readEntry(a, 1<<20)
	y, err2 := readEntry(b, 1<<20)
	return err1 == nil && err2 == nil && bytes.Equal(x, y)
}

func readEntry(f *zip.File, limit uint64) ([]byte, error) {
	if f.UncompressedSize64 > limit {
		return nil, fmt.Errorf("%s exceeds size limit", f.Name)
	}
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(r)
}

// Decode just the media references. Never serialize the project back to JSON:
// script order in Scratch 3 depends on the original object order.
type target struct {
	Costumes []struct {
		ID     int    `json:"baseLayerID"`
		MD5    string `json:"baseLayerMD5"`
		File   string `json:"md5ext"`
		Format string `json:"dataFormat"`
	} `json:"costumes"`
	Sounds []struct {
		ID     int    `json:"soundID"`
		MD5    string `json:"md5"`
		File   string `json:"md5ext"`
		Format string `json:"dataFormat"`
	} `json:"sounds"`
}

type scratchInput struct {
	archive *zip.Reader
	// Optional fast path for full SVG reads in the browser worker.
	inflateSVG func(*zip.File) ([]byte, error)
}

func (z scratchInput) prepare() (project, manifest []byte, local assets, err error) {
	files, err := index(z.archive, false)
	if err != nil {
		return nil, nil, nil, err
	}
	if files["project.json"] == nil {
		return nil, nil, nil, errors.New("missing project.json")
	}
	project, err = readEntry(files["project.json"], maxJSON)
	if err != nil {
		return nil, nil, nil, err
	}
	var doc struct {
		target
		Name     *string  `json:"objName"`
		Children []target `json:"children"`
		Targets  []target `json:"targets"`
	}
	if err = json.Unmarshal(project, &doc); err != nil {
		return nil, nil, nil, fmt.Errorf("project.json: %w", err)
	}
	sb2 := doc.Targets == nil && doc.Name != nil
	targets := doc.Targets
	if sb2 {
		targets = append(doc.Children, doc.target)
	}
	if len(targets) == 0 {
		return nil, nil, nil, errors.New("expected a Scratch 2 or 3 project")
	}
	local = make(assets)
	meta := make(map[string]metadata)
	var retained int64
	add := func(name, md5 string, id int, format string, sound bool) error {
		if sb2 {
			name = md5
			numbered := strconv.Itoa(id) + path.Ext(md5)
			if (id > 0 || (sound && id == 0)) && files[numbered] != nil {
				name = numbered
			}
		}
		if files[name] == nil || name == "project.json" || strings.Contains(name, "/") {
			return fmt.Errorf("missing or invalid Scratch asset %q", name)
		}
		if _, ok := local[name]; ok {
			return nil
		}
		if sb2 || format == "" {
			format = strings.TrimPrefix(path.Ext(name), ".")
		}
		info, data, err := z.inspect(files[name], strings.ToLower(format), sb2, sound)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		retained += int64(len(data))
		if retained > maxExpanded {
			return errors.New("normalized media exceeds local size limit")
		}
		meta[name] = info
		local[name] = preparedAsset{original: files[name], normalized: data}
		return nil
	}
	for _, t := range targets {
		for _, c := range t.Costumes {
			if err := add(c.File, c.MD5, c.ID, c.Format, false); err != nil {
				return nil, nil, nil, err
			}
		}
		for _, s := range t.Sounds {
			if err := add(s.File, s.MD5, s.ID, s.Format, true); err != nil {
				return nil, nil, nil, err
			}
		}
	}
	manifest, err = json.Marshal(struct {
		Assets map[string]metadata `json:"assets"`
	}{meta})
	if err != nil {
		return nil, nil, nil, err
	}
	if len(project)+len(manifest) > maxJSON {
		return nil, nil, nil, errors.New("project and manifest exceed 32 MiB")
	}
	return project, manifest, local, nil
}

// Decode pairs individually so a duplicate destination cannot silently
// overwrite an earlier mapping when unmarshalling a JSON object into a map.
func mappings(data []byte) (map[string]string, error) {
	var doc struct {
		Assets json.RawMessage `json:"assets"`
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(doc.Assets))
	if tok, err := dec.Token(); err != nil || tok != json.Delim('{') {
		return nil, errors.New("expected an assets map")
	}
	result := map[string]string{}
	for dec.More() {
		key, err := dec.Token()
		if err != nil {
			return nil, err
		}
		dest := key.(string)
		var src string
		if err = dec.Decode(&src); err != nil {
			return nil, err
		}
		if src == "" || result[dest] != "" || !strings.HasPrefix(dest, "assets/") || !fs.ValidPath(dest) || strings.ContainsAny(dest, "\\:\x00") {
			return nil, fmt.Errorf("invalid or duplicate asset destination %q", dest)
		}
		result[dest] = src
	}
	return result, nil
}

func (local assets) assemble(partial *zip.Reader, out io.Writer) error {
	files, err := index(partial, true)
	if err != nil {
		return err
	}
	if files["main.spx"] == nil || files["assets/index.json"] == nil {
		return errors.New("incomplete XBP response")
	}
	var refs map[string]string
	if mapping := files[manifestPath]; mapping != nil {
		data, err := readEntry(mapping, maxJSON)
		if err != nil {
			return err
		}
		refs, err = mappings(data)
		if err != nil {
			return fmt.Errorf("%s: %w", manifestPath, err)
		}
		delete(files, manifestPath)
	}
	if len(refs)+len(files) > maxEntries {
		return errors.New("too many XBP entries")
	}
	var size uint64
	for _, f := range files {
		size += f.UncompressedSize64
	}
	used := make(map[string]bool)
	for dest, key := range refs {
		a, ok := local[key]
		if !ok || files[dest] != nil {
			return fmt.Errorf("unresolved or conflicting asset %q at %q", key, dest)
		}
		used[key] = true
		if a.normalized == nil {
			size += a.original.UncompressedSize64
		} else {
			size += uint64(len(a.normalized))
		}
		if size > maxExpanded {
			return errors.New("assembled XBP exceeds local size limit")
		}
	}
	if len(used) != len(local) {
		return errors.New("missing asset mappings")
	}
	w := zip.NewWriter(out)
	for _, f := range partial.File {
		if files[f.Name] == f {
			if err := w.Copy(f); err != nil {
				return err
			}
		}
	}
	for _, dest := range slices.Sorted(maps.Keys(refs)) {
		a := local[refs[dest]]
		if a.normalized != nil {
			entry, err := w.CreateHeader(&zip.FileHeader{Name: dest, Method: zip.Store})
			if err != nil {
				return err
			}
			if _, err = entry.Write(a.normalized); err != nil {
				return err
			}
		} else {
			// Reuse compressed data and CRC, stripping the old name and ZIP extras.
			f := *a.original
			f.Name, f.Extra, f.Comment, f.NonUTF8 = dest, nil, "", false
			f.Flags |= 0x800
			if err := w.Copy(&f); err != nil {
				return err
			}
		}
	}
	return w.Close()
}

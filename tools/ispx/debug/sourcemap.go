package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
)

// sourcePoint describes one final Wasm byte offset reported by the linker.
type sourcePoint struct {
	Offset int    `json:"offset"`
	File   string `json:"file"`
	Line   int    `json:"line"`
	Column int    `json:"column"`
}

// sourceFile holds the source snapshot and path to display in DevTools.
type sourceFile struct {
	name string
	text string
}

// sourceMap describes the v3 source map consumed by browser developer tools.
type sourceMap struct {
	Version        int      `json:"version"`
	File           string   `json:"file"`
	Sources        []string `json:"sources"`
	SourcesContent []string `json:"sourcesContent"`
	Names          []string `json:"names"`
	Mappings       string   `json:"mappings"`
}

// readBuildSources snapshots the Go files selected for the debug build.
func readBuildSources(t goToolchain) (map[string]sourceFile, error) {
	cmd := t.command("js", "wasm", "list", "-mod=readonly", "-deps", "-json=Dir,ImportPath,GoFiles", ".")
	cmd.Stderr = os.Stderr
	data, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("list debug packages: %w", err)
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	sources := make(map[string]sourceFile)
	for {
		var pkg struct {
			Dir        string
			ImportPath string
			GoFiles    []string
		}
		if err := decoder.Decode(&pkg); err == io.EOF {
			break
		} else if err != nil {
			return nil, err
		}
		if !slices.Contains(debugPackages, pkg.ImportPath) {
			continue
		}
		for _, file := range pkg.GoFiles {
			filename := filepath.Join(pkg.Dir, file)
			content, err := os.ReadFile(filename)
			if err != nil {
				return nil, err
			}
			sources[filename] = sourceFile{
				name: path.Join("go", pkg.ImportPath, file),
				text: string(content),
			}
		}
	}
	return sources, nil
}

// makeSourceMap encodes source positions on the single generated line of a Wasm source map.
func makeSourceMap(name string, points []sourcePoint, sources map[string]sourceFile) (sourceMap, error) {
	result := sourceMap{Version: 3, File: name, Names: []string{}}
	type mappedFile struct {
		index int
		lines []string
	}
	files := make(map[string]mappedFile)
	var mappings strings.Builder
	lastOffset, lastFile, lastLine, lastColumn := 0, 0, 0, 0
	mapped := false
	for _, point := range points {
		source, exists := sources[point.File]
		if !exists && !mapped {
			continue
		}
		if mappings.Len() > 0 {
			mappings.WriteByte(',')
		}
		writeVLQ(&mappings, point.Offset-lastOffset)
		lastOffset = point.Offset
		mapped = exists
		if !mapped {
			continue
		}

		file, ok := files[point.File]
		if !ok {
			file = mappedFile{
				index: len(result.Sources),
				lines: strings.Split(source.text, "\n"),
			}
			files[point.File] = file
			result.Sources = append(result.Sources, source.name)
			result.SourcesContent = append(result.SourcesContent, source.text)
		}
		line := point.Line - 1
		byteColumn := max(0, point.Column-1)
		if line < 0 || line >= len(file.lines) || byteColumn > len(file.lines[line]) {
			return sourceMap{}, fmt.Errorf("invalid source position %s:%d:%d", source.name, point.Line, point.Column)
		}
		column := 0
		for _, r := range file.lines[line][:byteColumn] {
			column++
			if r > 0xffff {
				column++
			}
		}
		writeVLQ(&mappings, file.index-lastFile)
		writeVLQ(&mappings, line-lastLine)
		writeVLQ(&mappings, column-lastColumn)
		lastFile, lastLine, lastColumn = file.index, line, column
	}
	if len(result.Sources) == 0 {
		return sourceMap{}, fmt.Errorf("the Go linker produced no matching source positions")
	}
	result.Mappings = mappings.String()
	return result, nil
}

// writeVLQ writes a source map's signed base64 variable-length quantity.
func writeVLQ(out *strings.Builder, value int) {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	var n uint
	if value < 0 {
		n = uint(-value)<<1 | 1
	} else {
		n = uint(value) << 1
	}
	for n >= 32 {
		out.WriteByte(alphabet[n&31|32])
		n >>= 5
	}
	out.WriteByte(alphabet[n])
}

// publishWasm writes the immutable source map before replacing the Wasm binary that references it.
func publishWasm(output, wasm, positions string, sources map[string]sourceFile) (string, error) {
	data, err := os.ReadFile(positions)
	if err != nil {
		return "", err
	}
	var points []sourcePoint
	if err := json.Unmarshal(data, &points); err != nil {
		return "", err
	}
	for file, source := range sources {
		data, err := os.ReadFile(file)
		if err != nil {
			return "", err
		}
		if string(data) != source.text {
			return "", fmt.Errorf("source changed during debug build: %s", file)
		}
	}
	name := filepath.Base(output)
	mapping, err := makeSourceMap(name, points, sources)
	if err != nil {
		return "", err
	}
	encoded, err := json.Marshal(mapping)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(encoded)
	mapName := fmt.Sprintf("%s.%x.map", name, digest[:16])

	dir := filepath.Dir(output)
	stage, err := os.MkdirTemp(dir, ".ispx-debug-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	mapStage := filepath.Join(stage, mapName)
	wasmStage := filepath.Join(stage, name)
	if err := os.WriteFile(mapStage, encoded, 0o644); err != nil {
		return "", err
	}
	if err := writeWasm(wasmStage, wasm, url.PathEscape(mapName)); err != nil {
		return "", err
	}
	mapPath := filepath.Join(dir, mapName)
	if err := os.Rename(mapStage, mapPath); err != nil {
		return "", err
	}
	return mapPath, os.Rename(wasmStage, output)
}

// writeWasm copies the Wasm module and appends its sourceMappingURL custom section.
func writeWasm(output, input, mapURL string) error {
	in, err := os.Open(input)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(output)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	const name = "sourceMappingURL"
	section := binary.AppendUvarint(nil, uint64(len(name)))
	section = append(section, name...)
	section = binary.AppendUvarint(section, uint64(len(mapURL)))
	section = append(section, mapURL...)
	header := binary.AppendUvarint([]byte{0}, uint64(len(section)))
	if _, err := out.Write(append(header, section...)); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

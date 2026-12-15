//go:build js && wasm

package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"compress/gzip"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"syscall/js"
)

// FileReaderSync is available in dedicated workers. Read only the ranges
// requested by archive/zip instead of copying an entire File into Go memory.
type blobReader struct {
	file, reader js.Value
	start        int64
	data         []byte
}

func (b *blobReader) ReadAt(p []byte, off int64) (int, error) {
	n := 0
	for n < len(p) {
		pos := off + int64(n)
		if pos < b.start || pos >= b.start+int64(len(b.data)) {
			b.start = pos
			chunk := b.file.Call("slice", pos, pos+256*1024)
			if chunk.Get("size").Int() == 0 {
				return n, io.EOF
			}
			buf := b.reader.Call("readAsArrayBuffer", chunk)
			b.data = b.data[:chunk.Get("size").Int()]
			js.CopyBytesToGo(b.data, js.Global().Get("Uint8Array").New(buf))
		}
		n += copy(p[n:], b.data[pos-b.start:])
	}
	return n, nil
}

func openArchive(file js.Value) (*zip.Reader, error) {
	size := int64(file.Get("size").Float())
	if size > maxExpanded {
		return nil, errors.New("archive exceeds local size limit")
	}
	b := &blobReader{file: file, reader: js.Global().Get("FileReaderSync").New(), data: make([]byte, 0, 256*1024)}
	return zip.NewReader(b, size)
}

// Accumulate Blob parts outside the Go heap. The resulting Blob is
// structured-cloned to the editor without a second full-size ArrayBuffer.
type blobParts struct{ parts js.Value }

func (b blobParts) Write(p []byte) (int, error) {
	buf := js.Global().Get("Uint8Array").New(len(p))
	js.CopyBytesToJS(buf, p)
	b.parts.Call("push", js.Global().Get("Blob").New([]any{buf}))
	return len(p), nil
}

func jsonPart(data []byte) js.Value {
	var buf bytes.Buffer
	gz, _ := gzip.NewWriterLevel(&buf, gzip.BestSpeed)
	gz.Write(data)
	gz.Close()
	mime := "application/json"
	if buf.Len() < len(data) {
		data = buf.Bytes()
		mime = "application/gzip"
	}
	part := js.Global().Get("Uint8Array").New(len(data))
	js.CopyBytesToJS(part, data)
	return js.Global().Get("Blob").New([]any{part}, map[string]any{"type": mime})
}

func convert(file js.Value) error {
	archive, err := openArchive(file)
	if err != nil {
		return err
	}
	input := scratchInput{archive: archive}
	if js.Global().Get("inflateScratch").Type() == js.TypeFunction {
		input.inflateSVG = inflateSVG
	}
	project, manifest, local, err := input.prepare()
	if err != nil {
		return err
	}
	response := make(chan js.Value, 1)
	receive := js.FuncOf(func(_ js.Value, args []js.Value) any {
		response <- args[0].Get("data")
		return nil
	})
	js.Global().Set("onmessage", receive)
	js.Global().Call("postMessage", map[string]any{"type": "compile", "project": jsonPart(project), "manifest": jsonPart(manifest)})
	partial, err := openArchive(<-response)
	js.Global().Set("onmessage", js.Null())
	receive.Release()
	if err != nil {
		return err
	}
	out := blobParts{js.Global().Get("Array").New()}
	w := bufio.NewWriterSize(out, 512*1024)
	if err = local.assemble(partial, w); err != nil {
		return err
	}
	if err = w.Flush(); err != nil {
		return err
	}
	blob := js.Global().Get("Blob").New(out.parts, map[string]any{"type": "application/zip"})
	js.Global().Call("postMessage", map[string]any{"type": "done", "xbp": blob})
	return nil
}

func fail(err any) {
	js.Global().Call("postMessage", map[string]any{"type": "error", "message": fmt.Sprint(err)})
}

func main() {
	defer func() {
		if e := recover(); e != nil {
			fail(e)
		}
	}()
	if err := convert(js.Global().Get("scratchFile")); err != nil {
		fail(err)
	}
}

// Reading a raw range bypasses archive/zip's checksum reader, so enforce
// the declared size and CRC before using the decoded bytes.
func inflateSVG(f *zip.File) ([]byte, error) {
	offset, err := f.DataOffset()
	if err != nil {
		return nil, err
	}
	raw := js.Global().Call("inflateScratch", offset, f.CompressedSize64, f.UncompressedSize64)
	if raw.Length() != int(f.UncompressedSize64) {
		return nil, zip.ErrFormat
	}
	b := make([]byte, raw.Length())
	js.CopyBytesToGo(b, raw)
	if crc32.ChecksumIEEE(b) != f.CRC32 {
		return nil, zip.ErrChecksum
	}
	return b, nil
}

package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/webp"
)

const maxSVG = 32 << 20

func (z scratchInput) inspect(f *zip.File, format string, sb2, sound bool) (metadata, []byte, error) {
	// Only SVGs require the entire file. Small entries cost less to read
	// through the existing range buffer than to make another worker call.
	if z.inflateSVG != nil && !sound && format == "svg" && f.Method == zip.Deflate &&
		f.UncompressedSize64 <= maxSVG && f.CompressedSize64 <= maxSVG && f.CompressedSize64 >= 16<<10 {
		data, err := z.inflateSVG(f)
		if err != nil {
			return metadata{}, nil, err
		}
		if m, ok := bitmap(data[:min(len(data), 4096)]); ok {
			return m, nil, nil
		}
		return normalizeSVG(data, sb2)
	}
	r, err := f.Open()
	if err != nil {
		return metadata{}, nil, err
	}
	defer r.Close()
	in := bufio.NewReader(r)
	header, err := in.Peek(4096)
	if err != nil && err != io.EOF {
		return metadata{}, nil, err
	}
	if sound {
		switch {
		case len(header) >= 12 && string(header[:4]) == "RIFF" && string(header[8:12]) == "WAVE":
			return inspectWAV(in)
		case bytes.HasPrefix(header, []byte("ID3")) || (len(header) >= 3 && header[0] == 255 && header[1]&224 == 224 && header[1]&6 != 0 && header[1]&24 != 8 && header[2]&240 != 240 && header[2]&12 != 12):
			format = "mp3"
		case format == "adpcm":
			format = "wav"
		case format != "mp3" && format != "wav":
			return metadata{}, nil, errors.New("unsupported audio format")
		}
		return metadata{Format: format}, nil, nil
	}
	if m, ok := bitmap(header); ok {
		return m, nil, nil
	}
	if format == "svg" || bytes.Contains(header, []byte("<svg")) {
		if f.UncompressedSize64 > maxSVG {
			return metadata{}, nil, errors.New("SVG exceeds 32 MiB")
		}
		// Let ReadFrom read through EOF to check the ZIP length and CRC
		// without growing the buffer again at the end.
		var buf bytes.Buffer
		buf.Grow(int(f.UncompressedSize64) + bytes.MinRead)
		_, err := buf.ReadFrom(in)
		if err != nil {
			return metadata{}, nil, err
		}
		return normalizeSVG(buf.Bytes(), sb2)
	}
	// Some JPEG headers (e.g. embedded EXIF thumbnails) exceed the sniff window.
	switch format {
	case "png", "gif", "jpg", "jpeg", "webp", "bmp":
		return metadata{Format: format}, nil, nil
	}
	return metadata{}, nil, errors.New("unsupported image format")
}

// Ordinary PCM files only need the RIFF headers. Read the audio payload only
// when Scratch used IMA ADPCM, which the web player cannot play directly.
func inspectWAV(r io.Reader) (metadata, []byte, error) {
	m := metadata{Format: "wav"}
	if _, err := io.CopyN(io.Discard, r, 12); err != nil {
		return m, nil, err
	}
	var codec, channels, align, framesPerBlock, frames int
	var rate uint32
	le := binary.LittleEndian
	var h [8]byte
	for {
		if _, err := io.ReadFull(r, h[:]); err != nil {
			return m, nil, err
		}
		n := int64(le.Uint32(h[4:]))
		body := &io.LimitedReader{R: r, N: n}
		switch string(h[:4]) {
		case "fmt ":
			var b [20]byte
			if k, _ := io.ReadFull(body, b[:]); k < 16 {
				return m, nil, errors.New("invalid WAV format")
			}
			codec, channels, rate, align = int(le.Uint16(b[:])), int(le.Uint16(b[2:])), le.Uint32(b[4:]), int(le.Uint16(b[12:]))
			framesPerBlock = int(le.Uint16(b[18:]))
		case "fact":
			var b [4]byte
			if _, err := io.ReadFull(body, b[:]); err == nil {
				frames = int(le.Uint32(b[:]))
			}
		case "data":
			if rate == 0 || rate > 768000 || align == 0 || channels == 0 {
				return m, nil, errors.New("invalid WAV header")
			}
			m.Rate = int(rate)
			if codec != 0x11 {
				m.Samples = int(n) / align
				return m, nil, nil
			}
			if n > 64<<20 || channels > 2 || align < channels*4 {
				return m, nil, errors.New("invalid or oversized ADPCM data")
			}
			data := make([]byte, n)
			if _, err := io.ReadFull(body, data); err != nil {
				return m, nil, errors.New("truncated ADPCM data")
			}
			pcm, err := decodeIMA(data, channels, align, framesPerBlock, frames, m.Rate)
			if err != nil {
				return m, nil, err
			}
			m.Samples = (len(pcm) - 44) / (2 * channels)
			return m, pcm, nil
		}
		if _, err := io.CopyN(io.Discard, r, body.N+n%2); err != nil {
			return m, nil, err
		}
	}
}

func bitmap(data []byte) (metadata, bool) {
	c, actual, err := image.DecodeConfig(bytes.NewReader(data))
	if actual == "" {
		return metadata{}, false
	}
	if actual == "jpeg" {
		actual = "jpg"
	}
	m := metadata{Format: actual}
	if err == nil {
		m.Width, m.Height = c.Width, c.Height
	}
	return m, true
}

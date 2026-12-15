package main

import (
	"bytes"
	"encoding/binary"
	"slices"
	"strings"
	"testing"
)

func TestSVG(t *testing.T) {
	const src = `<svg viewBox="-2, 3, 480, 360"><path stroke-width="none" style="stroke-width:-1;fill:red"/><rect stroke-width=".5px"/><text font-family="Marker">好</text></svg>`
	m, normalized, err := normalizeSVG([]byte(src), false)
	if err != nil {
		t.Fatal(err)
	}
	if m.OffsetX != -2 || m.OffsetY != 3 || !slices.Equal(m.Fonts, []string{"Marker", "NotoSansCJKsc"}) {
		t.Fatal(m)
	}
	got := string(normalized)
	if strings.Contains(got, "none") || strings.Contains(got, "-1;") || !strings.Contains(got, `stroke-width=".5px"`) || !strings.Contains(got, `font-family="Marker, NotoSansCJKsc"`) {
		t.Fatal(got)
	}
	_, unchanged, err := normalizeSVG([]byte(`<svg viewBox="0 0 12 15"><rect width="12" height="15"/></svg>`), false)
	if err != nil || unchanged != nil {
		t.Error("unexpected changes to valid SB3 SVG")
	}
	if _, _, err := normalizeSVG([]byte("not SVG"), true); err == nil {
		t.Error("accepted invalid SVG")
	}
}

func TestEmbeddedImages(t *testing.T) {
	// A Scratch SVG can contain both a visible image and another copy
	// inside XML-escaped JSON. Edits on either side must preserve both.
	payload := strings.Repeat("QUJD", 65536)
	const first = `<svg viewBox="3 -4 10 11"><image width="10" height="11" href="data:image/png;base64,`
	const between = `" data-extra="{&quot;source&quot;:&quot;data:image/png;base64,REVG&quot;}"/>`
	const last = `<image href='data:image/jpeg;base64,R0hJ'/></svg>`
	input := first + payload + between + last
	meta, data, err := normalizeSVG([]byte(input), false)
	if err != nil || data != nil || meta.OffsetX != 3 || meta.OffsetY != -4 {
		t.Fatalf("unchanged SVG should reuse the ZIP member, got %d bytes, %v, %v", len(data), meta, err)
	}
	edited := first + payload + between + `<path stroke-width="none"/><text font-family="Marker">好</text>` + last
	want := first + payload + between + `<path/><text font-family="Marker, NotoSansCJKsc">好</text>` + last
	m, data, err := normalizeSVG([]byte(edited), false)
	if err != nil || string(data) != want || !slices.Equal(m.Fonts, []string{"Marker", "NotoSansCJKsc"}) {
		t.Fatalf("incorrect SVG after restoring inline images, got %d bytes, %v, %v", len(data), m, err)
	}
}

func TestEmbeddedImageLayout(t *testing.T) {
	for _, src := range []string{
		`<svg><image x="3" y="4" width="20" height="30" href="data:image/png;base64,QUJD"/></svg>`,
		`<svg><image x="3" y="4" width="20" height="30" href="data:image/svg+xml,%3Csvg%2F%3E"/></svg>`,
		`<svg><image x="3" y="4" width="20" height="30" style="fill:url(data:image/png;base64,QUJD)"/></svg>`,
	} {
		m, got, err := normalizeSVG([]byte(src), true)
		want, full, fullErr := normalizeMarkup([]byte(src), true)
		if err != nil || fullErr != nil || !bytes.Equal(got, full) || m.OffsetX != want.OffsetX || m.OffsetY != want.OffsetY ||
			!bytes.Contains(got, []byte(`viewBox="3 4 20 30"`)) {
			t.Errorf("lost embedded image dimensions: %s %v", got, err)
		}
	}
}

func TestLegacySVG(t *testing.T) {
	src := "<svg><text x='12' y='12' font-family='Helvetica' font-size='22' transform='matrix(1,0,0,1,3,7)'>A\r\rB</text></svg>"
	m, normalized, err := normalizeSVG([]byte(src), true)
	if err != nil || m.OffsetX != 5 || !slices.Equal(m.Fonts, []string{"Sans Serif"}) {
		t.Fatalf("%v %v", m, err)
	}
	got := string(normalized)
	if strings.Count(got, `dy="1.13em"`) != 3 || !strings.Contains(got, "matrix(1 0 0 1 5 4)") || strings.Contains(got, "y='12'") {
		t.Fatal(got)
	}
	_, rect, err := normalizeSVG([]byte(`<svg><rect width="35.2" height="69.6" x="0" y="290.4" fill="#FFFFFF" stroke="#DDDDDD"/></svg>`), true)
	if err != nil || !bytes.Contains(rect, []byte(`viewBox="-0.5469 289.8438 36.2813 70.7031"`)) {
		t.Fatalf("%s %v", rect, err)
	}
}

func TestSVGFontsAndRelativePaths(t *testing.T) {
	const src = `<svg><text style="font-family: 'Marker'" transform="scale(2)">Γεια</text></svg>`
	m, normalized, err := normalizeSVG([]byte(src), false)
	if err != nil || !slices.Equal(m.Fonts, []string{"Marker", "NotoSansCJKsc"}) ||
		!bytes.Contains(normalized, []byte(`style="font-family: Marker, NotoSansCJKsc" transform="scale(2)"`)) {
		t.Fatalf("%s %v %v", normalized, m, err)
	}
	_, normalized, err = normalizeSVG([]byte(`<svg><path d="m3,4l2,-1c1,0 2,1 2,2z"/></svg>`), true)
	if err != nil || !bytes.Contains(normalized, []byte(`viewBox="2.5 2.5 5 3"`)) {
		t.Fatalf("%s %v", normalized, err)
	}
}

func TestScratchAudio(t *testing.T) {
	// Mono IMA WAV. The predictor starts at 0. Nibbles 1,2 decode to 1,4.
	raw := []byte("RIFF\x3a\x00\x00\x00WAVEfmt \x14\x00\x00\x00")
	le := binary.LittleEndian
	for _, v := range []uint16{17, 1, 22050, 0, 0, 0, 5, 4, 2, 3} {
		raw = le.AppendUint16(raw, v)
	}
	raw = append(raw, []byte("fact\x04\x00\x00\x00\x03\x00\x00\x00data\x05\x00\x00\x00")...)
	raw = append(raw, 0, 0, 0, 0, 0x21, 0)
	f := testArchive(t, "sound.wav", string(raw)).File[0]
	m, pcm, err := (scratchInput{}).inspect(f, "wav", true, true)
	if err != nil || m.Rate != 22050 || m.Samples != 3 || m.Format != "wav" {
		t.Fatalf("%v %v", m, err)
	}
	if len(pcm) != 50 || le.Uint16(pcm[20:]) != 1 || le.Uint16(pcm[34:]) != 16 || !bytes.Equal(pcm[44:], []byte{0, 0, 1, 0, 4, 0}) {
		t.Fatalf("invalid PCM %x", pcm)
	}
	info, unchanged, err := inspectWAV(bytes.NewReader(pcm))
	if err != nil || info.Rate != m.Rate || info.Samples != m.Samples || unchanged != nil {
		t.Fatalf("unexpected PCM change %v %v", info, err)
	}
	if _, _, err = inspectWAV(bytes.NewReader(raw[:len(raw)-2])); err == nil {
		t.Error("accepted truncated WAV")
	}
}

func TestStereoIMA(t *testing.T) {
	pcm, err := decodeIMA([]byte{1, 0, 0, 0, 2, 0, 0, 0, 0x1, 0, 0, 0, 0x9, 0, 0, 0}, 2, 16, 0, 2, 44100)
	if err != nil || !bytes.Equal(pcm[44:], []byte{1, 0, 2, 0, 2, 0, 1, 0}) {
		t.Fatalf("%x %v", pcm, err)
	}
	if _, err = decodeIMA([]byte{0}, 1, 4, 1, 0, 44100); err == nil {
		t.Error("accepted short block")
	}
}

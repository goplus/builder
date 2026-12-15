package main

import (
	"encoding/xml"
	"fmt"
	"math"
	"regexp"
	"strings"

	"github.com/srwiley/rasterx"
)

var (
	textPos       = regexp.MustCompile(`\s+(x|y|stroke-width|alignment-baseline|xml:space)\s*=\s*("[^"]*"|'[^']*')`)
	textTransform = regexp.MustCompile(`\s+transform\s*=\s*("[^"]*"|'[^']*')`)
)

// Scratch 2 uses Flash coordinates and literal line breaks. Match the
// advances and origin corrections from scratch-svg-renderer's transformText.
func legacyText(attrs, body string) (string, string) {
	if strings.Contains(body, "<") {
		return attrs, body
	}
	tok, err := xml.NewDecoder(strings.NewReader("<text" + attrs + "/>")).Token()
	if err != nil {
		return attrs, body
	}
	a := attributes(tok.(xml.StartElement))
	size := fontSize(a)
	spacing, shift := 1.2, 0.0
	switch firstFamily(a["font-family"]) {
	case "", "sans serif":
		spacing, shift = 1.13, -3
	case "serif":
		spacing, shift = 1.25, -4
	case "handwriting":
		spacing, shift = 2, -11
	case "marker":
		spacing, shift = 1.45, -6
	case "curly":
		spacing, shift = 1.38, -6
	case "scratch":
		spacing, shift = 0.89, -3
	}
	m := transform(rasterx.Identity, a["transform"]).Translate(2, shift*size/22)
	matrix := fmt.Sprintf(` transform="matrix(%.6g %.6g %.6g %.6g %.6g %.6g)"`, m.A, m.B, m.C, m.D, m.E, m.F)
	attrs = textPos.ReplaceAllString(attrs, "")
	if textTransform.MatchString(attrs) {
		attrs = textTransform.ReplaceAllString(attrs, matrix)
	} else {
		attrs += matrix
	}
	attrs += ` stroke-width="1" alignment-baseline="text-before-edge" xml:space="preserve"`
	var s strings.Builder
	body = strings.ReplaceAll(body, "\r\n", "\n")
	for line := range strings.SplitSeq(strings.ReplaceAll(body, "\r", "\n"), "\n") {
		if line == "" {
			line = " "
		}
		s.WriteString(`<tspan x="0" style="white-space: pre" dy="` + decimal(spacing) + `em">`)
		s.WriteString(line)
		s.WriteString("</tspan>")
	}
	return attrs, s.String()
}

func firstFamily(family string) string {
	first, _, _ := strings.Cut(family, ",")
	return strings.ToLower(strings.Trim(strings.TrimSpace(first), "'\""))
}

func fontSize(attrs map[string]string) float64 {
	if size := number(attrs["font-size"]); size > 0 {
		return size
	}
	return 18
}

// Store only horizontal advances and line metrics, without shipping font
// outlines. Coordinates use the same 1/64 px precision as OpenType layout.
type fontMetrics struct {
	units, ascent, descent, height int
	widths                         [96]int
	kern                           map[string]int
	greek, cyrillic                bool
}

func (b *bounds) text(m rasterx.Matrix2D, attrs map[string]string, dec *xml.Decoder) bool {
	size := fontSize(attrs)
	family := firstFamily(attrs["font-family"])
	face, ok := metrics[family]
	if !ok {
		face = metrics["sans serif"]
	}
	px := func(units int) float64 {
		return math.Round(float64(units)*math.Round(size*64)/float64(face.units)) / 64
	}
	asc, desc := px(face.ascent), px(face.descent)
	if family == "curly" {
		asc *= 0.95
	}
	asc += 0.03 * px(face.height)
	y := 0.0
	for {
		tok, err := dec.Token()
		if err != nil {
			return false
		}
		var line string
		x := 0.0
		switch node := tok.(type) {
		case xml.EndElement:
			return true
		case xml.StartElement:
			if node.Name.Local != "tspan" {
				return false
			}
			a := attributes(node)
			x = number(a["x"])
			dy, em := strings.CutSuffix(a["dy"], "em")
			step := number(dy)
			if em {
				step *= size
			}
			y += step
			if dec.DecodeElement(&line, &node) != nil {
				return false
			}
		case xml.CharData:
			line = string(node)
			if strings.TrimSpace(line) == "" {
				continue
			}
		default:
			continue
		}
		width := 0.0
		var prev byte
		for _, r := range line {
			if r < 32 || r > 126 {
				r = 127
			}
			if prev != 0 {
				width += float64(face.kern[string([]byte{prev, byte(r)})]) / 64
			}
			width += px(face.widths[r-32])
			prev = byte(r)
		}
		if family == "serif" {
			width *= 0.9
		}
		switch attrs["text-anchor"] {
		case "end":
			x -= width
		case "middle":
			x -= width / 2
		}
		b.rect(m, x, y-asc, width, asc+desc)
	}
}

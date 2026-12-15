package main

import (
	"bytes"
	"encoding/xml"
	"image"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/srwiley/oksvg"
	"github.com/srwiley/rasterx"
	"golang.org/x/image/math/fixed"
)

// The Flash editor exports paths in stage coordinates. Compute their bounds
// after the nested transforms, without rasterizing a stage-sized image.
type bounds struct{ left, top, right, bottom float64 }

func (b *bounds) add(x, y float64) {
	b.left = min(b.left, x)
	b.right = max(b.right, x)
	b.top = min(b.top, y)
	b.bottom = max(b.bottom, y)
}
func (b *bounds) rect(m rasterx.Matrix2D, x, y, w, h float64) {
	b.add(m.Transform(x, y))
	b.add(m.Transform(x+w, y))
	b.add(m.Transform(x, y+h))
	b.add(m.Transform(x+w, y+h))
}

var transformRE = regexp.MustCompile(`(matrix|translate|scale|rotate)\s*\(([^)]*)\)`)

func transform(m rasterx.Matrix2D, s string) rasterx.Matrix2D {
	for _, match := range transformRE.FindAllStringSubmatch(s, -1) {
		args := strings.Fields(strings.ReplaceAll(match[2], ",", " "))
		var a [6]float64
		for i := 0; i < min(6, len(args)); i++ {
			a[i] = number(args[i])
		}
		switch match[1] {
		case "matrix":
			m = m.Mult(rasterx.Matrix2D{A: a[0], B: a[1], C: a[2], D: a[3], E: a[4], F: a[5]})
		case "translate":
			m = m.Translate(a[0], a[1])
		case "scale":
			if len(args) == 1 {
				a[1] = a[0]
			}
			m = m.Scale(a[0], a[1])
		case "rotate":
			m = m.Translate(a[1], a[2]).Rotate(a[0]*math.Pi/180).Translate(-a[1], -a[2])
		}
	}
	return m
}

func attributes(node xml.StartElement) map[string]string {
	attrs := make(map[string]string, len(node.Attr))
	for _, a := range node.Attr {
		attrs[a.Name.Local] = a.Value
	}
	for decl := range strings.SplitSeq(attrs["style"], ";") {
		if k, v, ok := strings.Cut(decl, ":"); ok {
			attrs[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	return attrs
}

func shapeBounds(data []byte) (bounds, bool) {
	b := bounds{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)}
	paths := b
	useRaster := false
	type state struct {
		matrix rasterx.Matrix2D
		stroke float64
	}
	stack := []state{{rasterx.Identity, 1}}
	pad := 0.0
	dec := xml.NewDecoder(bytes.NewReader(data))
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return b, false
		}
		switch node := tok.(type) {
		case xml.StartElement:
			st := stack[len(stack)-1]
			attrs := attributes(node)
			if node.Name.Local == "defs" || attrs["display"] == "none" || attrs["visibility"] == "hidden" {
				if dec.Skip() != nil {
					return b, false
				}
				continue
			}
			if tr := attrs["transform"]; tr != "" {
				st.matrix = transform(st.matrix, tr)
			}
			if width := attrs["stroke-width"]; width != "" {
				st.stroke = number(width)
			}
			m := st.matrix
			if node.Name.Local == "text" {
				if !b.text(m, attrs, dec) {
					return b, false
				}
				continue
			}
			stack = append(stack, st)
			switch node.Name.Local {
			case "path":
				if !useRaster && !paths.path(m, attrs["d"]) {
					useRaster = true
				}
			case "image":
				b.rect(m, number(attrs["x"]), number(attrs["y"]), number(attrs["width"]), number(attrs["height"]))
				continue
			case "rect", "line", "ellipse", "circle", "polygon", "polyline", "use":
				useRaster = true
			default:
				continue
			}
			scale := math.Sqrt((m.A*m.A + m.B*m.B + m.C*m.C + m.D*m.D) / 2)
			pad = max(pad, st.stroke*scale/2)
		case xml.EndElement:
			stack = stack[:len(stack)-1]
		}
	}
	if useRaster {
		if !b.includeGeometry(data) {
			return b, false
		}
	} else if paths.left <= paths.right {
		b.add(paths.left, paths.top)
		b.add(paths.right, paths.bottom)
	}
	if b.right < b.left || b.bottom < b.top {
		return b, false
	}
	if b.right == b.left || b.bottom == b.top {
		return b, b.right > b.left || b.bottom > b.top
	}
	return bounds{b.left - pad, b.top - pad, b.right + pad, b.bottom + pad}, true
}

// For shapes from external SVG editors use the path iterator. Collect
// coordinates only, without allocating a canvas or drawing any pixels.
type geometryScanner struct {
	*rasterx.ScannerGV
	b *bounds
}

func (s geometryScanner) Start(p fixed.Point26_6) { s.b.add(float64(p.X)/64, float64(p.Y)/64) }
func (s geometryScanner) Line(p fixed.Point26_6)  { s.Start(p) }
func (s geometryScanner) Draw()                   {}

func (b *bounds) includeGeometry(data []byte) bool {
	icon, err := oksvg.ReadIconStream(bytes.NewReader(data), oksvg.IgnoreErrorMode)
	if err != nil || icon == nil {
		return false
	}
	// Keep stroke-only paths visible to the iterator. The actual stroke
	// expansion is applied once, after combining all geometry and text.
	for i := range icon.SVGPaths {
		icon.SVGPaths[i].LineWidth = 0.1
	}
	s := geometryScanner{rasterx.NewScannerGV(1, 1, nil, image.Rectangle{}), b}
	icon.Draw(rasterx.NewDasher(1, 1, s), 1)
	return true
}

var pathNumber = regexp.MustCompile(`^[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?`)

// Keep full precision for Scratch paths, including relative paths from
// imported costumes. Defer the other SVG commands to the general iterator.
func (b *bounds) path(m rasterx.Matrix2D, d string) bool {
	const sep = " ,\t\r\n"
	var origin, point [2]float64
	for d = strings.TrimSpace(d); len(d) > 0; d = strings.TrimLeft(d, sep) {
		cmd := d[0]
		d = d[1:]
		count := 2
		switch cmd {
		case 'Z', 'z':
			point = origin
			continue
		case 'C', 'c':
			count = 6
		case 'L', 'M', 'l', 'm':
		default:
			return false
		}
		var v [6]float64
		for i := 0; i < count; i++ {
			d = strings.TrimLeft(d, sep)
			num := pathNumber.FindString(d)
			n, err := strconv.ParseFloat(num, 64)
			if err != nil {
				return false
			}
			d = d[len(num):]
			if cmd >= 'a' {
				n += point[i%2]
			}
			v[i] = n
		}
		x, y := m.Transform(point[0], point[1])
		point = [2]float64{v[count-2], v[count-1]}
		if cmd == 'M' || cmd == 'm' {
			origin = point
		}
		u, w := m.Transform(point[0], point[1])
		if count == 6 {
			p, q := m.Transform(v[0], v[1])
			r, s := m.Transform(v[2], v[3])
			extendCurve(&b.left, &b.right, x, p, r, u)
			extendCurve(&b.top, &b.bottom, y, q, s, w)
		}
		b.add(u, w)
	}
	return true
}

// Evaluate a cubic at the interior roots of its derivative. Control points
// can lie far outside the visible path and should not enlarge the costume.
func extendCurve(lo, hi *float64, a, b, c, d float64) {
	eval := func(t float64) {
		if t <= 0 || t >= 1 {
			return
		}
		u := 1 - t
		v := u*u*u*a + 3*u*u*t*b + 3*u*t*t*c + t*t*t*d
		*lo = min(*lo, v)
		*hi = max(*hi, v)
	}
	p, q, r := d-3*c+3*b-a, a-2*b+c, b-a
	if math.Abs(p) < 1e-12 {
		if q != 0 {
			eval(-r / (2 * q))
		}
	} else if delta := q*q - p*r; delta >= 0 {
		eval((-q - math.Sqrt(delta)) / p)
		eval((-q + math.Sqrt(delta)) / p)
	}
}

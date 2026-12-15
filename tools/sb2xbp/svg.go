package main

import (
	"bytes"
	"encoding/xml"
	"errors"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

const cssFamily = `(?:&quot;[^&"<>]*&quot;|'[^'<>]*'|"[^"<>]*"|[^;,"'{}<>]+)`

var (
	svgStart    = regexp.MustCompile(`(?is)<svg\b[^>]*>`)
	strokeAttr  = regexp.MustCompile(`(?i)\s+stroke-width\s*=\s*("[^"]*"|'[^']*')`)
	strokeStyle = regexp.MustCompile(`(?i)\bstroke-width\s*:\s*([^;"'}]*);?`)
	length      = regexp.MustCompile(`(?i)^\+?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?(?:%|px|pt|pc|mm|cm|in|em|ex)?$`)
	fontAttr    = regexp.MustCompile(`(?i)\bfont-family\s*=\s*("[^"]*"|'[^']*')`)
	fontStyle   = regexp.MustCompile(`(?i)\bfont-family\s*:\s*(` + cssFamily + `(?:\s*,\s*` + cssFamily + `)*)`)
	textElement = regexp.MustCompile(`(?is)<text\b([^>]*)>(.*?)</text\s*>`)
	dimensions  = regexp.MustCompile(`(?i)\s+(width|height|viewBox)\s*=\s*("[^"]*"|'[^']*')`)
)

func normalizeSVG(data []byte, sb2 bool) (metadata, []byte, error) {
	// Scratch often stores a bitmap as a large data URI in an SVG wrapper.
	// Keep the image element and its dimensions for layout, but don't run
	// the stroke and font regexps over megabytes of encoded pixels.
	prefix := []byte("data:image/")
	var markup []byte
	var images [][]byte
	rest := data
	for {
		i := bytes.Index(rest, prefix)
		if i < 0 {
			break
		}
		if i == 0 {
			return normalizeMarkup(data, sb2)
		}
		quote := rest[i-1]
		if bytes.HasSuffix(rest[:i], []byte("&quot;")) {
			// Scratch can embed another copy in XML-escaped JSON metadata.
			quote = '&'
		} else if quote != '"' && quote != '\'' {
			return normalizeMarkup(data, sb2)
		}
		start := i + len(prefix)
		n := bytes.IndexByte(rest[start:], quote)
		if n < 0 || !bytes.Contains(rest[start:start+min(n, 80)], []byte(";base64,")) {
			return normalizeMarkup(data, sb2)
		}
		markup = append(markup, rest[:start]...)
		images = append(images, rest[start:start+n])
		rest = rest[start+n:]
	}
	if len(images) == 0 {
		return normalizeMarkup(data, sb2)
	}
	markup = append(markup, rest...)
	m, changed, err := normalizeMarkup(markup, sb2)
	if err != nil || changed == nil {
		return m, nil, err
	}
	// A rewrite must leave exactly one slot per image. Fall back to the
	// original input if a malformed attribute removed a slot.
	if bytes.Count(changed, prefix) != len(images) {
		return normalizeMarkup(data, sb2)
	}
	out := make([]byte, 0, len(data)-len(markup)+len(changed))
	for _, image := range images {
		end := bytes.Index(changed, prefix) + len(prefix)
		out = append(out, changed[:end]...)
		out = append(out, image...)
		changed = changed[end:]
	}
	return m, append(out, changed...), nil
}

func normalizeMarkup(data []byte, sb2 bool) (metadata, []byte, error) {
	m := metadata{Format: "svg"}
	src := data

	for _, pattern := range []*regexp.Regexp{strokeAttr, strokeStyle} {
		data = pattern.ReplaceAllFunc(data, func(match []byte) []byte {
			value := strings.TrimSpace(strings.Trim(string(pattern.FindSubmatch(match)[1]), "\"'"))
			if !length.MatchString(value) {
				return nil
			}

			return match
		})
	}
	if bytes.Contains(data, []byte("<text")) || bytes.Contains(data, []byte("font-family")) {
		data = normalizeText(data, sb2, &m)
	}
	root := svgStart.FindIndex(data)
	if root == nil {
		return m, nil, errors.New("missing svg element")
	}
	tag := string(data[root[0]:root[1]])
	var width, height float64
	hasViewBox := false
	for _, attr := range dimensions.FindAllStringSubmatch(tag, -1) {
		value := strings.Trim(attr[2], "\"'")
		switch strings.ToLower(attr[1]) {
		case "width":
			width = number(value)
		case "height":
			height = number(value)
		case "viewbox":
			fields := strings.Fields(strings.ReplaceAll(value, ",", " "))
			if len(fields) == 4 {
				m.OffsetX, m.OffsetY = number(fields[0]), number(fields[1])
				hasViewBox = true
			}
		}
	}
	if sb2 {
		if b, ok := shapeBounds(data); ok {
			m.OffsetX, m.OffsetY = round(b.left), round(b.top)
			width, height = round(b.right-b.left), round(b.bottom-b.top)
			hasViewBox = false
		}
		if !hasViewBox && (width > 0 || height > 0) {
			for _, a := range [][2]string{{"width", decimal(width)}, {"height", decimal(height)}, {"viewBox", strings.Join([]string{decimal(m.OffsetX), decimal(m.OffsetY), decimal(width), decimal(height)}, " ")}} {
				tag = setDimension(tag, a[0], a[1])
			}
			data = bytes.Join([][]byte{data[:root[0]], []byte(tag), data[root[1]:]}, nil)
		}
	}
	if bytes.Equal(src, data) {
		return m, nil, nil
	}
	return m, data, nil
}

func round(n float64) float64  { return math.Round(n*1e4)/1e4 + 0 }
func decimal(n float64) string { return strconv.FormatFloat(n, 'f', -1, 64) }
func setDimension(tag, key, value string) string {
	attr := " " + key + "=\"" + value + "\""
	for _, loc := range dimensions.FindAllStringSubmatchIndex(tag, -1) {
		if strings.EqualFold(tag[loc[2]:loc[3]], key) {
			return tag[:loc[0]] + attr + tag[loc[1]:]
		}
	}
	end := len(tag) - 1
	if tag[end-1] == '/' {
		end--
	}
	return tag[:end] + attr + tag[end:]
}

func number(s string) float64 {
	v, err := strconv.ParseFloat(strings.TrimSuffix(strings.TrimSpace(s), "px"), 64)
	if err != nil {
		return 0
	}
	return v
}

func normalizeText(data []byte, sb2 bool, m *metadata) []byte {
	seen := map[string]bool{}
	add := func(s string) {
		if !seen[s] {
			seen[s] = true
			m.Fonts = append(m.Fonts, s)
		}
	}
	legacy := map[string]string{"helvetica": "Sans Serif", "mystery": "Curly", "gloria": "Handwriting", "donegal": "Serif"}
	// The server bundles project fonts. Only send family names, never faces.
	for _, pattern := range []*regexp.Regexp{fontAttr, fontStyle} {
		data = pattern.ReplaceAllFunc(data, func(match []byte) []byte {
			raw := string(pattern.FindSubmatch(match)[1])
			value := raw
			if pattern == fontAttr {
				value = raw[1 : len(raw)-1]
			}
			names := strings.Split(value, ",")
			supported := false
			for i, name := range names {
				name = strings.Trim(strings.TrimSpace(strings.ReplaceAll(name, "&quot;", "\"")), "'\"")
				if alias := legacy[strings.ToLower(name)]; alias != "" {
					supported = true
					if sb2 {
						name = alias
					}
				}
				if name == "" {
					continue
				}
				if _, ok := metrics[strings.ToLower(name)]; ok {
					supported = true
				}
				add(name)
				if strings.EqualFold(name, "serif") {
					name = "&quot;" + name + "&quot;"
				}
				names[i] = name
			}
			if !supported {
				names = append(names, "Sans Serif")
				add("Sans Serif")
			}
			if value == "" {
				return match
			}
			start := len(match) - len(raw)
			if pattern == fontAttr {
				start++
			}
			return []byte(string(match[:start]) + strings.Join(names, ", ") + string(match[start+len(value):]))
		})
	}
	return textElement.ReplaceAllFunc(data, func(text []byte) []byte {
		parts := textElement.FindSubmatch(text)
		attrs, body := string(parts[1]), string(parts[2])
		face := metrics["sans serif"]
		if tok, err := xml.NewDecoder(strings.NewReader("<text" + attrs + "/>")).Token(); err == nil {
			if f, ok := metrics[firstFamily(attributes(tok.(xml.StartElement))["font-family"])]; ok {
				face = f
			}
		}
		var fallback []string
		dec := xml.NewDecoder(bytes.NewReader(parts[2]))
		for {
			token, err := dec.Token()
			if err != nil {
				break
			}
			chars, ok := token.(xml.CharData)
			if !ok {
				continue
			}
			for _, r := range string(chars) {
				family := fallbackFont(r, &face)
				if family != "" && !strings.Contains(attrs, family) && !slices.Contains(fallback, family) {
					fallback = append(fallback, family)
					add(family)
				}
			}
		}
		if len(fallback) > 0 {
			suffix := ", " + strings.Join(fallback, ", ")
			if fontStyle.MatchString(attrs) {
				attrs = fontStyle.ReplaceAllString(attrs, "$0"+suffix)
			} else if fontAttr.MatchString(attrs) {
				attrs = fontAttr.ReplaceAllStringFunc(attrs, func(s string) string { return s[:len(s)-1] + suffix + s[len(s)-1:] })
			} else {
				attrs += ` font-family="Sans Serif` + suffix + `"`
				add("Sans Serif")
			}
		}
		if sb2 {
			attrs, body = legacyText(attrs, body)
		}
		return []byte("<text" + attrs + ">" + body + "</text>")
	})
}

func fallbackFont(r rune, face *fontMetrics) string {
	switch {
	case r < 128:
		return ""
	case !face.greek && unicode.Is(unicode.Greek, r), !face.cyrillic && unicode.Is(unicode.Cyrillic, r):
		return "NotoSansCJKsc"
	case r >= 0xa720 && r <= 0xa7ff:
		return "NotoSansLatinExtD"
	case unicode.In(r, unicode.Han, unicode.Hangul, unicode.Hiragana, unicode.Katakana) || r >= 0x3000 && r <= 0x303f || r >= 0xff01 && r <= 0xffef:
		return "NotoSansCJKsc"
	case unicode.Is(unicode.Arabic, r):
		return "NotoSansArabic"
	case r >= 0x1f000 && r <= 0x1faff:
		return "Heart Emoji"
	case r >= 0x1d400 && r <= 0x1d7ff:
		return "NotoSansMath"
	case unicode.Is(unicode.Coptic, r):
		return "NotoSansCoptic"
	case unicode.Is(unicode.Gothic, r):
		return "NotoSansGothic"
	case unicode.Is(unicode.So, r):
		return "NotoSansSymbols2"
	case unicode.IsLetter(r) && !unicode.In(r, unicode.Latin, unicode.Cyrillic, unicode.Greek):
		return "NotoSansScripts"
	}
	return ""
}

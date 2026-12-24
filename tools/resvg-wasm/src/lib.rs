use std::collections::HashMap;

use js_sys::{Array, Uint8Array};
use resvg::usvg::{self, Font, FontData, FontFamily, FontKey, FontResolver};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct RenderOptions {
    max_size: u32,
}

#[wasm_bindgen]
impl RenderOptions {
    #[wasm_bindgen(constructor)]
    pub fn new(max_size: u32) -> RenderOptions {
        RenderOptions { max_size }
    }
}

fn error(message: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&message.to_string())
}

fn render_size(width: u32, height: u32, max_size: u32) -> (u32, u32, f32) {
    let scale = (max_size as f32 / width as f32)
        .min(max_size as f32 / height as f32)
        .min(1.0);
    (
        (width as f32 * scale).ceil() as u32,
        (height as f32 * scale).ceil() as u32,
        scale,
    )
}

#[wasm_bindgen]
#[derive(Default)]
pub struct Renderer {
    faces: Vec<FontData>,
    aliases: HashMap<String, FontKey>,
}

impl Renderer {
    fn add_font(&mut self, name: String, data: Vec<u8>) -> Result<(), String> {
        ttf_parser::Face::parse(&data, 0)
            .map_err(|_| format!("failed to load font family {name}"))?;
        self.aliases.insert(name, FontKey(self.faces.len() as u64));
        self.faces.push(FontData::new(data, 0));
        Ok(())
    }

    fn candidates(&self, font: &Font) -> impl Iterator<Item = FontKey> {
        font.families().iter().filter_map(|family| match family {
            FontFamily::Named(name) => self.aliases.get(name.as_str()).copied(),
            _ => None,
        })
    }
}

impl FontResolver for Renderer {
    fn select_font(&self, font: &Font) -> Option<FontKey> {
        self.candidates(font).next()
    }

    fn select_fallback(&self, c: char, font: &Font, used: &[FontKey]) -> Option<FontKey> {
        self.candidates(font).find(|key| {
            if used.contains(key) {
                return false;
            }
            let data = &self.faces[key.0 as usize];
            ttf_parser::Face::parse(data.as_bytes(), data.index)
                .is_ok_and(|face| face.glyph_index(c).is_some())
        })
    }

    fn load(&self, key: FontKey) -> Option<FontData> {
        self.faces.get(key.0 as usize).cloned()
    }
}

#[wasm_bindgen]
impl Renderer {
    #[wasm_bindgen(constructor)]
    pub fn new(font_names: Vec<String>, font_buffers: Array) -> Result<Renderer, JsValue> {
        if font_names.len() != font_buffers.length() as usize {
            return Err(error("font names and buffers must have the same length"));
        }

        let mut renderer = Self::default();
        for (name, value) in font_names.into_iter().zip(font_buffers.iter()) {
            renderer
                .add_font(name, Uint8Array::new(&value).to_vec())
                .map_err(error)?;
        }
        Ok(renderer)
    }

    pub fn render(&self, svg: &str, render_options: &RenderOptions) -> Result<Vec<u8>, JsValue> {
        let resolvers = usvg::Resolvers {
            font: self,
            ..Default::default()
        };
        let tree =
            usvg::Tree::from_str(svg, &usvg::Options::default(), &resolvers).map_err(error)?;
        let size = tree.size().to_int_size();
        let (width, height, scale) =
            render_size(size.width(), size.height(), render_options.max_size);
        let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height)
            .ok_or_else(|| error("failed to create SVG render target"))?;
        resvg::render(
            &tree,
            resvg::tiny_skia::Transform::from_scale(scale, scale),
            &mut pixmap.as_mut(),
        );
        pixmap.encode_png().map_err(error)
    }
}

#[cfg(test)]
mod tests {
    use super::{RenderOptions, Renderer, render_size};

    fn preview(text: &str) -> Vec<u8> {
        let mut renderer = Renderer::default();
        for (alias, filename) in [("Latin", "default"), ("Chinese", "basic-chinese")] {
            let path = format!("../../gui/src/assets/fonts/{filename}/{filename}.ttf");
            renderer
                .add_font(alias.into(), std::fs::read(path).unwrap())
                .unwrap();
        }
        let svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="240" height="48">
                <text y="32" font-size="24">{text}</text>
            </svg>"#
        );
        renderer.render(&svg, &RenderOptions::new(256)).unwrap()
    }

    #[test]
    fn fallback_is_scoped_to_each_span() {
        let mixed = preview(
            r#"<tspan font-family="Latin, Chinese">中</tspan><tspan font-family="Latin">中</tspan>"#,
        );
        let explicit = preview(
            r#"<tspan font-family="Chinese">中</tspan><tspan font-family="Latin">中</tspan>"#,
        );
        assert!(mixed == explicit);
        assert!(mixed != preview(r#"<tspan font-family="Latin">中中</tspan>"#));
        assert!(mixed != preview(r#"<tspan font-family="Chinese">中中</tspan>"#));
    }

    #[test]
    fn fallback_continues_after_complex_clusters() {
        for prefix in ["A❤️B", "👩‍💻", "Cafe\u{301}"] {
            let mixed = preview(&format!(
                r#"<tspan font-family="Latin, Missing, Chinese">{prefix}中文</tspan>"#
            ));
            let explicit = preview(&format!(
                r#"<tspan font-family="Latin, Missing, Chinese">{prefix}</tspan><tspan font-family="Chinese">中文</tspan>"#
            ));
            assert!(mixed == explicit, "fallback failed after {prefix}");
        }
    }

    #[test]
    fn render_size_preserves_a_small_svg() {
        assert_eq!(render_size(800, 600, 1024), (800, 600, 1.0));
    }

    #[test]
    fn render_size_downscales_a_large_svg() {
        assert_eq!(render_size(2048, 1024, 1024), (1024, 512, 0.5));
    }
}

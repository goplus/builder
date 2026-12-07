import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from convert import FORMAT, MANIFEST, convert, json_bytes


class ConvertTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.source = Path(self.temp.name) / "legacy.xbcs.zip"
        self.output = Path(self.temp.name) / "converted.xbcs.zip"
        self.cover = b"\x00\x80\xff"
        self.manifest = {
            "format": FORMAT,
            "version": 3,
            "courseSeries": {
                "kind": "guided",
                "title": "系列",
                "description": "说明",
                "thumbnail": {"path": "cover.png"},
                "order": -2,
            },
            "units": [{"title": "第一单元", "courseCount": 1}, {"title": "空单元", "courseCount": 0}],
            "courses": [{"title": "第一课", "thumbnail": {"path": "lesson.jpg"}}],
            "projects": [],
        }

    def pack(self, files=None):
        with ZipFile(self.source, "w") as source:
            source.writestr(MANIFEST, json_bytes(self.manifest))
            source.writestr("cover.png", self.cover)
            source.writestr("lesson.jpg", b"lesson thumbnail")
            for path, data in (files or {}).items():
                source.writestr(path, data)

    def convert_and_read(self, order=None):
        with ZipFile(self.source) as source, ZipFile(self.output, "w") as destination:
            convert(source, destination, order)
        with ZipFile(self.output) as result:
            manifest = json.loads(result.read(MANIFEST))
            course = result.read(manifest["courses"][0]["path"])
            self.assertEqual(result.read(manifest["courseSeries"]["thumbnail"]["path"]), self.cover)
            projects = {item["path"]: result.read(item["path"]) for item in manifest["projects"]}
        with ZipFile(io.BytesIO(course)) as package:
            files = {name: package.read(name) for name in package.namelist()}
        return manifest, files, projects

    def test_guided_versions_preserve_prompt_route_order_and_sample(self):
        entrypoint = "/editor/author/Sample/sprites/%E7%8C%AB/code?t=1#start"
        prompt = "先读程序。  \r\n\r\n继续。\n"
        content = {"entrypoint": entrypoint, "prompt": prompt}
        course = self.manifest["courses"][0]
        self.manifest["projects"] = [{"fullName": "author/Sample", "name": "Sample", "path": "sample.xbp"}]
        for version in (1, 2, 3):
            with self.subTest(version=version):
                self.manifest["version"] = version
                if version == 3:
                    course["content"] = content
                else:
                    self.manifest["courseSeries"].pop("kind", None)
                    course.update(content)
                self.pack({"sample.xbp": b"archived sample bytes"})
                manifest, files, projects = self.convert_and_read()
                self.assertEqual(manifest["version"], 4)
                self.assertEqual(manifest["courseSeries"]["kind"], "guided")
                self.assertEqual(manifest["courseSeries"]["order"], -2)
                self.assertEqual(manifest["units"], self.manifest["units"])
                self.assertEqual(manifest["courses"], [{"path": "courses/0.xbp"}])
                self.assertEqual(manifest["projects"], [{"owner": "author", "name": "Sample", "path": "projects/0.xbp"}])
                self.assertEqual(projects["projects/0.xbp"], b"archived sample bytes")
                self.assertEqual(json.loads(files["builder-meta.json"]), {"type": "guided-course", "displayName": "第一课"})
                self.assertEqual(files["builder-thumbnail.jpg"], b"lesson thumbnail")
                self.assertEqual(json.loads(files["index.json"]), {"entrypoint": entrypoint})
                self.assertEqual(files["prompt.md"], prompt.encode("utf-8"))

    def test_playground_preserves_each_file_and_uses_explicit_order(self):
        self.manifest["courseSeries"]["kind"] = "playground"
        self.manifest["courses"][0]["files"] = "courses/0"
        original = {
            "index.json": b'{"project":{"root":"exercise","type":"spx"}}',
            "main_course.gox": b'play "opening"',
            "assets/videos/opening/index.json": b'{"path":"opening.webm"}',
            "assets/videos/opening/opening.webm": self.cover,
            "exercise/assets/cat.png": self.cover[::-1],
        }
        self.pack({f"courses/0/{path}": data for path, data in original.items()})
        manifest, files, _ = self.convert_and_read(order=19)
        self.assertEqual(manifest["courseSeries"]["order"], 19)
        self.assertEqual(json.loads(files.pop("builder-meta.json")), {"type": "playground-course", "displayName": "第一课"})
        self.assertEqual(files.pop("builder-thumbnail.jpg"), b"lesson thumbnail")
        self.assertEqual(files, original)

    def test_missing_sample_leaves_no_output(self):
        self.manifest["courses"][0]["content"] = {"entrypoint": "/editor/author/missing", "prompt": ""}
        self.pack()
        result = subprocess.run(
            [sys.executable, str(Path(__file__).with_name("convert.py")), self.source, self.output],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("Missing sample project packages: author/missing", result.stderr)
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()

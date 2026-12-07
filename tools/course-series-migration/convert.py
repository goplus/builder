#!/usr/bin/env python3
"""Convert a legacy XBuilder course series ZIP to the v4 archive format."""

import argparse
import io
import json
import re
import sys
import tempfile
from pathlib import Path
from urllib.parse import unquote
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile

FORMAT = "xbuilder-course-series"
MANIFEST = "course-series.json"
XBP_METADATA = "builder-meta.json"
XBP_THUMBNAIL = "builder-thumbnail"


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False).encode("utf-8")


def validate_path(path):
    if "\\" in path or "\0" in path or any(part in ("", ".", "..") for part in path.split("/")):
        raise ValueError(f"Invalid ZIP path: {path!r}")
    return path


def files_in(archive):
    paths = [validate_path(info.filename) for info in archive.infolist() if not info.is_dir()]
    if len(paths) != len(set(paths)):
        raise ValueError("ZIP contains duplicate file paths")
    return set(paths)


def string(value, label):
    if not isinstance(value, str):
        raise ValueError(f"{label} must be a string")
    return value


def title_field(value, label, limit):
    value = string(value, label)
    if not 1 <= len(value) <= limit or "\n" in value:
        raise ValueError(f"{label} must contain 1–{limit} characters on one line")
    return value


def image_path(thumbnail):
    path = validate_path(thumbnail["path"])
    if not Path(path).suffix:
        raise ValueError(f"Thumbnail has no file extension: {path!r}")
    return path


def guided_files(course, version, examples):
    if course.get("references"):
        raise ValueError("Legacy Guided references have no v4 equivalent; review this lesson before conversion")
    content = course["content"] if version == 3 else course
    entrypoint = string(content["entrypoint"], "Guided entrypoint")
    match = re.match(r"^/editor/([^/?#]+)/([^/?#]+)", entrypoint)
    if match:
        owner, name = (unquote(part, errors="strict") for part in match.groups())
        examples.add((owner.lower(), name.lower()))
    prompt = string(content["prompt"], "Guided prompt")
    return {"index.json": json_bytes({"entrypoint": entrypoint}), "prompt.md": prompt.encode("utf-8")}


def playground_files(source, paths, folder):
    prefix = validate_path(folder) + "/"
    files = {path[len(prefix):]: source.read(path) for path in sorted(paths) if path.startswith(prefix)}
    for required in ("index.json", "main_course.gox"):
        if required not in files:
            raise ValueError(f"Missing Playground file: {prefix}{required}")
    for path in files:
        if path == XBP_METADATA or Path(path).with_suffix("").as_posix() == XBP_THUMBNAIL:
            raise ValueError(f"Playground file conflicts with reserved XBP path: {path}")
    return files


def course_package(kind, title, thumbnail_path, thumbnail, files):
    with io.BytesIO() as buffer:
        with ZipFile(buffer, "w", ZIP_DEFLATED) as package:
            package.writestr(XBP_METADATA, json_bytes({"type": f"{kind}-course", "displayName": title}))
            package.writestr(XBP_THUMBNAIL + Path(thumbnail_path).suffix, thumbnail)
            for path, data in files.items():
                package.writestr(path, data)
        return buffer.getvalue()


def convert(source, destination, order):
    paths = files_in(source)
    legacy = json.loads(source.read(MANIFEST))
    version = legacy["version"]
    if legacy["format"] != FORMAT or type(version) is not int or version not in (1, 2, 3):
        raise ValueError("Expected a legacy XBuilder course series archive (v1, v2 or v3)")
    series = legacy["courseSeries"]
    kind = series.get("kind", "guided")
    if kind not in ("guided", "playground") or (kind == "playground" and version != 3):
        raise ValueError(f"Unexpected series kind: {kind!r}")

    cover_path = image_path(series["thumbnail"])
    metadata = {
        "kind": kind,
        "title": title_field(series["title"], "Series title", 200),
        "description": string(series["description"], "Series description"),
        "thumbnail": {"path": "thumbnails/course-series" + Path(cover_path).suffix},
    }
    if order is None:
        order = series.get("order")
    if order is not None:
        if type(order) is not int:
            raise ValueError("Series order must be an integer")
        metadata["order"] = order
    destination.writestr(metadata["thumbnail"]["path"], source.read(cover_path))

    units = []
    for unit in legacy.get("units", []):
        count = unit["courseCount"]
        if type(count) is not int or count < 0:
            raise ValueError("Unit course counts must be nonnegative integers")
        units.append({"title": title_field(unit["title"], "Unit title", 100), "courseCount": count})
    if units and sum(unit["courseCount"] for unit in units) != len(legacy["courses"]):
        raise ValueError("Unit course counts do not match the course list")

    courses = []
    examples = set()
    for ordinal, course in enumerate(legacy["courses"], 1):
        title = course["title"]
        try:
            title = title_field(title, "Lesson title", 100)
            if title.strip() != title:
                raise ValueError("Project display names cannot have surrounding whitespace")
            thumbnail_path = image_path(course["thumbnail"])
            if kind == "guided":
                files = guided_files(course, version, examples)
            else:
                files = playground_files(source, paths, course["files"])
            path = f"courses/{ordinal - 1}.xbp"
            data = course_package(kind, title, thumbnail_path, source.read(thumbnail_path), files)
            destination.writestr(path, data, compress_type=ZIP_STORED)
            courses.append({"path": path})
        except (TypeError, ValueError, KeyError) as error:
            raise ValueError(f"Lesson {ordinal} ({title!r}): {error}") from error

    projects = []
    for project in legacy.get("projects", []):
        owner, separator, name = project["fullName"].partition("/")
        if not owner or not separator or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", name):
            raise ValueError(f"Invalid sample project address: {project['fullName']!r}")
        key = (owner.lower(), name.lower())
        if key not in examples:
            raise ValueError(f"Unexpected or duplicate sample project: {owner}/{name}")
        examples.remove(key)
        path = f"projects/{len(projects)}.xbp"
        destination.writestr(path, source.read(validate_path(project["path"])), compress_type=ZIP_STORED)
        projects.append({"owner": owner, "name": name, "path": path})
    if examples:
        raise ValueError("Missing sample project packages: " + ", ".join("/".join(key) for key in sorted(examples)))

    destination.writestr(MANIFEST, json_bytes({
        "format": FORMAT,
        "version": 4,
        "courseSeries": metadata,
        "courses": courses,
        "units": units,
        "projects": projects,
    }))
    return metadata["title"], kind, len(courses), len(units), len(projects)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="legacy .xbcs.zip")
    parser.add_argument("output", type=Path, help="new .xbcs.zip (must not already exist)")
    parser.add_argument("--order", type=int, help="original series order, if absent from the legacy export")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(dir=args.output.parent) as directory:
            packed = Path(directory) / "converted.zip"
            with ZipFile(args.source) as source, ZipFile(packed, "w", ZIP_DEFLATED) as output:
                title, kind, courses, units, projects = convert(source, output, args.order)
            args.output.hardlink_to(packed)
    except (BadZipFile, KeyError, OSError, TypeError, ValueError) as error:
        parser.exit(1, f"Conversion failed: {error}\n")
    print(f"{args.output}: {title} ({kind}, {courses} lessons, {units} units, {projects} sample games)")


if __name__ == "__main__":
    main()

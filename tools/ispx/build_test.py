import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


REPO = Path(__file__).resolve().parents[2]
FAKE_GO = """#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys

sdk = Path(__file__).resolve().parents[1]
args = sys.argv[1:]
with open(os.environ['WASM_TEST_LOG'], 'a') as log:
    log.write(json.dumps({
        'sdk': str(sdk), 'cwd': Path.cwd().name, 'args': args,
        'goroot': os.environ.get('GOROOT'),
        'toolchain': os.environ.get('GOTOOLCHAIN'),
        'flags': os.environ.get('GOFLAGS'),
    }) + '\\n')
if args == ['env', 'GOROOT']:
    print(sdk)
elif args == ['env', 'GOVERSION']:
    print((sdk / 'version').read_text())
elif args == ['env', 'GOFLAGS']:
    print(os.environ.get('GOFLAGS', ''))
elif args[:2] in (['tool', 'compile'], ['tool', 'asm']):
    sys.exit(0 if sdk.name == 'patched go' else 2)
elif args[0] == 'build' or args[:2] == ['tool', 'pkgdatagen']:
    Path(args[args.index('-o') + 1]).write_text(sdk.name)
elif args[0] != 'generate':
    sys.exit('Unexpected go command: ' + repr(args))
"""


class BuildWasmTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="wasm build ")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for path in (
            "gui/build-wasm.sh",
            "tools/ispx/build.sh",
            "tools/spxls/build.sh",
            "tools/xgoexec-bundle/build.sh",
        ):
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPO / path, target)
        (self.root / "gui/src/assets/wasm").mkdir(parents=True)
        self.stock = self.make_sdk("stock go")
        self.patched = self.make_sdk("patched go")
        self.log = self.root / "commands.jsonl"

    def make_sdk(self, name):
        sdk = self.root / name
        (sdk / "bin").mkdir(parents=True)
        go = sdk / "bin/go"
        go.write_text(FAKE_GO)
        go.chmod(0o755)
        (sdk / "lib/wasm").mkdir(parents=True)
        (sdk / "lib/wasm/wasm_exec.js").write_text(name)
        (sdk / "version").write_text("go1.26.10")
        return sdk

    def build(self, patched_sdk=None, flags="-buildvcs=false"):
        env = dict(os.environ)
        env.pop("SPX_PATCH_GOROOT", None)
        env.pop("GOROOT", None)
        env.update(
            PATH=str(self.stock / "bin") + os.pathsep + env["PATH"],
            GOTOOLCHAIN="auto",
            GOFLAGS=flags,
            WASM_TEST_LOG=str(self.log),
        )
        if patched_sdk is not None:
            env["SPX_PATCH_GOROOT"] = str(patched_sdk)
        result = subprocess.run(
            ["bash", "gui/build-wasm.sh"],
            cwd=self.root, env=env, text=True, capture_output=True,
        )
        calls = [json.loads(line) for line in self.log.read_text().splitlines()]
        return result, calls

    def test_default_uses_stock_sdk(self):
        result, calls = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(all(call["sdk"] == str(self.stock) for call in calls))
        self.assertFalse(any("-ifacefuncval" in call["args"] for call in calls))
        self.assertFalse(any("-tags=goplus.ifacefuncval" in call["args"] for call in calls))

    def test_patch_is_scoped_to_ispx(self):
        result, calls = self.build(self.patched)
        self.assertEqual(result.returncode, 0, result.stderr)
        builds = {call["cwd"]: call for call in calls if call["args"][0] == "build"}
        self.assertEqual(set(builds), {"ispx", "spxls", "xgoexec-bundle"})
        for module, call in builds.items():
            patched = module == "ispx"
            self.assertEqual(call["sdk"], str(self.patched if patched else self.stock))
            self.assertEqual("-tags=goplus.ifacefuncval" in call["args"], patched)
            self.assertEqual(call["goroot"], str(self.patched) if patched else None)
            self.assertEqual(call["toolchain"], "local" if patched else "auto")
        self.assertTrue(all(call["flags"] == "-buildvcs=false" for call in calls))
        self.assertEqual(
            (self.root / "gui/src/assets/wasm/wasm_exec.js").read_text(), "stock go"
        )

    def test_stock_sdk_cannot_enable_patch_mode(self):
        result, calls = self.build(self.stock)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SPX_PATCH_GOROOT", result.stderr)
        self.assertFalse(any(
            call["cwd"] == "ispx" and call["args"][0] == "build" for call in calls
        ))
        self.assertFalse((self.root / "tools/ispx/ispx.wasm").exists())

    def test_mismatched_sdk_version_is_rejected(self):
        (self.patched / "version").write_text("go1.26.5")
        result, _ = self.build(self.patched)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("must match", result.stderr)
        self.assertFalse((self.root / "tools/ispx/ispx.wasm").exists())

    def test_existing_build_tags_are_not_silently_replaced(self):
        result, _ = self.build(self.patched, flags="-tags=custom")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("GOFLAGS without -tags", result.stderr)
        self.assertFalse((self.root / "tools/ispx/ispx.wasm").exists())


if __name__ == "__main__":
    unittest.main()

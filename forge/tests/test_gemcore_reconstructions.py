#!/usr/bin/env python3
"""GemCore reconstruction fixtures: specs, assessments, and hand-authored factories."""
from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GEMCORE = ROOT / "reconstructions" / "gemcore"
SUBJECTS = ("drill", "crystals", "miner-craft")
FACTORY_FILES = {
    "drill": GEMCORE / "src" / "createGemcoreDrillRigModel.ts",
    "crystals": GEMCORE / "src" / "createGemcoreCrystalClusterModel.ts",
    "miner-craft": GEMCORE / "src" / "createGemcoreMinerCraftModel.ts",
}
FACTORY_EXPORTS = {
    "drill": "createGemCoreDrillRigModel",
    "crystals": "createGemCoreCrystalClusterModel",
    "miner-craft": "createGemCoreMinerCraftModel",
}


def run_validate(spec: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            str(ROOT / "forge" / "stage2_spec" / "validate_sculpt_spec.py"),
            str(spec),
            "--strict-quality",
        ],
        capture_output=True,
        text=True,
        cwd=ROOT,
    )


class GemCoreReconstructionTest(unittest.TestCase):
    def test_admitted_references_exist(self):
        required = [
            GEMCORE / "references" / "library-capsule-2x.jpg",
            GEMCORE / "references" / "hero-capsule.jpg",
            GEMCORE / "references" / "gameplay-cyan-craft.jpg",
            GEMCORE / "references" / "gameplay-tan-craft.jpg",
        ]
        for path in required:
            self.assertTrue(path.is_file(), path)
            self.assertGreater(path.stat().st_size, 20_000, path)

    def test_specs_pass_strict_quality(self):
        for name in SUBJECTS:
            spec = GEMCORE / name / "object-sculpt-spec.json"
            result = run_validate(spec)
            self.assertEqual(result.returncode, 0, f"{name}: {result.stdout}\n{result.stderr}")
            self.assertIn("PASS", result.stdout)

    def test_assessments_are_filled_from_visual_inspection(self):
        for name in SUBJECTS:
            payload = json.loads((GEMCORE / name / "assessment.json").read_text(encoding="utf-8"))
            obj = payload["preSpecAssessment"]["objectClass"]
            self.assertNotEqual(obj["primaryDomain"], "unassessed", name)
            self.assertIn(obj["primaryDomain"], {"object", "character", "hybrid"})
            scores = payload["preSpecAssessment"]["complexity"]["scores"]
            self.assertTrue(any(int(value) > 0 for value in scores.values()), name)
            details = payload["preSpecAssessment"]["detailInventory"]["details"]
            self.assertGreaterEqual(len(details), 5, name)

    def test_suitability_is_conditional_for_busy_stills(self):
        for name in SUBJECTS:
            spec = json.loads((GEMCORE / name / "object-sculpt-spec.json").read_text(encoding="utf-8"))
            self.assertEqual(spec["suitability"], "conditional", name)
            self.assertEqual(spec["sourceImage"].startswith("reconstructions/gemcore/references/"), True)

    def test_hand_authored_factories_export_names(self):
        for name, path in FACTORY_FILES.items():
            text = path.read_text(encoding="utf-8")
            self.assertIn(f"export function {FACTORY_EXPORTS[name]}", text)
            self.assertIn("sculptRuntime", text)
            self.assertNotIn("from \"three/examples/jsm", text)

    def test_preview_wires_all_three_models(self):
        preview = (GEMCORE / "preview" / "main.ts").read_text(encoding="utf-8")
        for export in FACTORY_EXPORTS.values():
            self.assertIn(export, preview)
        self.assertIn("__IMG2THREEJS_READY__", preview)
        self.assertIn("__IMG2THREEJS_PARTS__", preview)
        self.assertIn("__IMG2THREEJS_CAPTURE__", preview)

    def test_textureless_cel_declaration_present(self):
        for name in SUBJECTS:
            spec = json.loads((GEMCORE / name / "object-sculpt-spec.json").read_text(encoding="utf-8"))
            declared = 0
            for material in spec["materials"]:
                textureless = material.get("textureless") or {}
                if textureless.get("declared"):
                    declared += 1
                    self.assertGreaterEqual(len(textureless.get("evidence") or []), 1, name)
            self.assertGreaterEqual(declared, 1, name)

    def test_author_script_is_present(self):
        script = GEMCORE / "tools" / "author_specs.py"
        self.assertTrue(script.is_file())
        text = script.read_text(encoding="utf-8")
        self.assertIn("def author_drill", text)
        self.assertIn("def author_crystals", text)
        self.assertIn("def author_craft", text)


if __name__ == "__main__":
    unittest.main()

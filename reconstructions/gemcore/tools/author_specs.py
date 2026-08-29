#!/usr/bin/env python3
"""Overlay GemCore subject-specific trees onto starter ObjectSculptSpec files.

The CLI starters already carry selfCorrectLoop, actionReadiness, lookDevTargets, and
buildPasses. This script replaces the unassessed classification, component tree, materials,
detail inventory, and feature-review targets with the illustrated drill rig, crystal cluster,
and in-game miner craft.
"""
from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


TEXTURELESS = {
    "declared": True,
    "evidence": [
        "library-capsule-2x.jpg and hero-capsule.jpg: cel-shaded illustration with flat colour regions and hard black outlines",
        "no grain, print, pore, or photographic microstructure is resolvable on the hull, drill, crystals, or craft",
    ],
}


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def dump(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def recipe(dominant: str, secondary: str, material_class: str, confidence: float) -> dict:
    return {
        "dominantAlbedo": dominant,
        "secondaryAlbedo": secondary,
        "materialClass": material_class,
        "materialClassConfidence": confidence,
    }


def feature(fid: str, kind: str, note: str, placement: str, size: float, confidence: float) -> dict:
    return {
        "id": fid,
        "kind": kind,
        "description": note,
        "placement": placement,
        "size": size,
        "orientation": "object-space",
        "geometryEffect": kind in {"bevel", "groove", "ridge", "hole"},
        "materialEffect": kind in {"gloss", "linework", "contour", "emissive", "stain"},
        "confidence": confidence,
    }


def attachment(socket: str, start: list[float], end: list[float], base: float, end_r: float, contact="butt") -> dict:
    return {
        "parentSocket": socket,
        "localStart": start,
        "localEnd": end,
        "contactType": contact,
        "baseRadius": base,
        "endRadius": end_r,
        "embedDepth": 0.04,
        "gapTolerance": 0.012,
        "evidenceRefs": ["full-object"],
    }


def component(
    cid: str,
    name: str,
    primitive: str,
    parent: str | None,
    position: list[float],
    scale: list[float],
    material: str,
    *,
    level="meso",
    role="body",
    rotation=None,
    importance=0.82,
    confidence=0.84,
    topology="assembled-solid",
    rationale="",
    sockets=None,
    local_features=None,
    anim_role="static",
    attach=None,
    recipe_albedo=None,
    collider="box",
    breakable=False,
) -> dict:
    rotation = rotation or [0.0, 0.0, 0.0]
    node = {
        "id": cid,
        "name": name,
        "level": level,
        "role": role,
        "importance": importance,
        "confidence": confidence,
        "primitive": primitive,
        "topologyClass": topology,
        "topologyRationale": rationale or (
            f"{name} is a discrete comic-style solid assembled from a {primitive} primitive, not a continuous organic sculpt."
        ),
        "geometryDescriptor": {
            "topologyIntent": "cel-shaded hard-surface reconstruction",
            "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.045, "segments": 3}
            if primitive == "box"
            else {"type": "none", "bevelRadius": 0.0, "segments": 1},
            "deformationStack": [],
            "uvStrategy": "generated procedural coordinates",
            "normalStrategy": "smooth vertex normals with inverted-hull outline",
        },
        "parent": parent,
        "attachment": attach,
        "dimensions": {
            "width": float(scale[0]),
            "height": float(scale[1]),
            "depth": float(scale[2]),
            "units": "relative",
            "confidence": confidence,
        },
        "transform": {"position": list(position), "rotation": list(rotation), "scale": list(scale)},
        "actionProfile": {
            "animationRole": anim_role,
            "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8},
            "transformChannels": {
                "translate": True,
                "rotate": True,
                "scale": True,
                "bend": False,
                "twist": anim_role == "spin",
                "detach": breakable,
                "visibility": True,
                "materialState": True,
            },
            "sockets": sockets or [],
            "collider": {"type": collider, "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": False, "notes": f"{collider} proxy"},
            "constraints": [],
            "destruction": {
                "breakable": breakable,
                "fractureGroup": cid,
                "seamRefs": [],
                "detachableFragments": [],
                "breakImpulse": 2.5 if breakable else 0.0,
                "debrisMaterial": material,
            },
        },
        "material": material,
        "materialLayers": [material],
        "deformations": [],
        "joints": [],
        "seams": [],
        "localFeatures": local_features or [],
        "surfaceDetail": {
            "macroRoughness": 0.22,
            "microRoughness": 0.04,
            "bumpAmplitude": 0.0,
            "normalPattern": "none — textureless cel fill",
            "displacementPattern": "",
            "occlusionPattern": "cavity darkening at seams and inset ports",
            "edgeWearPattern": "hard black outline instead of photographic wear",
            "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps.",
        },
        "evidenceRefs": ["full-object"],
        "details": [],
        "fidelityTier": "form-refinement",
        "colorMaterialRecipe": recipe_albedo or recipe("rgba(253, 233, 79, 1.0)", "rgba(232, 196, 48, 1.0)", "plastic", 0.86),
    }
    return node


def material(mid: str, name: str, color: str, secondary: list[str], roughness: float, metalness: float, **extra) -> dict:
    payload = {
        "id": mid,
        "name": name,
        "type": "physical",
        "shaderModel": "MeshPhysicalMaterial",
        "qualityTier": "hero",
        "baseColor": color,
        "color": color,
        "albedo": {
            "dominant": color,
            "secondary": secondary,
            "samplingNotes": "Sampled from the GemCore library-capsule illustration; lighting removed by choosing mid-tone cel fills, not highlight pixels.",
        },
        "colorVariation": {"palette": [color, *secondary], "pattern": "hard-region", "amplitude": 0.08, "regionalMasks": ["seam-darken"]},
        "roughness": {"base": roughness, "variation": 0.06, "map": "independent-cel-fill", "localResponse": "slightly lower roughness on highlight facets"},
        "metalness": {"base": metalness, "variation": 0.0},
        "clearcoat": extra.pop("clearcoat", 0.0),
        "clearcoatRoughness": extra.pop("clearcoatRoughness", 0.2),
        "emissive": extra.pop("emissive", "#000000"),
        "emissiveIntensity": extra.pop("emissiveIntensity", 0.0),
        "transmission": extra.pop("transmission", 0.0),
        "thickness": extra.pop("thickness", 0.0),
        "ior": extra.pop("ior", 1.5),
        "ambientOcclusion": {"cavityStrength": 0.2, "contactShadowBias": 0.25, "notes": "Darken inset ports, crystal roots, and hull/drill collar."},
        "wear": {"edgeWear": 0.0, "scratches": [], "chips": []},
        "dirt": {"amount": 0.0, "cavityBias": 0.0, "color": "#2F2A22"},
        "localOverrides": extra.pop("localOverrides", []),
        "textureless": deepcopy(TEXTURELESS),
        "shaderNotes": [
            "Cel-shaded reconstruction: MeshToonMaterial or MeshPhysicalMaterial with a hard outline hull.",
            "Do not invent photographic grain. Colour regions are flat with black contour.",
        ],
        "notes": extra.pop("notes", name),
    }
    payload.update(extra)
    return payload


def target(tid: str, name: str, tier: str, passes: list[str], refs: list[str], evidence: list[str], score=0.8) -> dict:
    return {
        "id": tid,
        "name": name,
        "tier": tier,
        "passIds": passes,
        "minimumScore": score,
        "mustPass": tier == "critical",
        "componentRefs": refs,
        "evidenceRefs": evidence,
    }


def apply_common(spec: dict, *, suitability: str, scores: dict, silhouette: dict, frame: dict, evidence: list, lighting: list, risks: list, assumptions: list) -> None:
    spec["suitability"] = suitability
    spec["scores"] = scores
    spec["silhouette"] = silhouette
    spec["coordinateFrame"] = frame
    spec["viewEvidence"] = evidence
    spec["lightingFromPhoto"] = lighting
    spec["risks"] = risks
    spec["assumptions"] = assumptions
    spec["proceduralStrategy"] = [
        "Block out the illustrated silhouette with rounded-box / cone / cluster primitives.",
        "Keep a named pivot per macro and meso part so the model is explodable and clickable.",
        "Rebuild identity with inverted-hull outlines and flat cel fills rather than projected photographs.",
        "Spin the drill and pulse crystal emissive as action anchors without baking animation into geometry.",
    ]


def fill_assessment(spec: dict, object_class: dict, complexity_scores: dict, reasoning: list[str], details: list[dict], feature_groups: list[dict], definition: list[str]) -> None:
    pre = spec["preSpecAssessment"]
    pre["objectClass"] = object_class
    pre["complexity"]["scores"] = complexity_scores
    pre["complexity"]["reasoning"] = reasoning
    pre["complexity"]["estimatedCounts"] = spec["qualityContract"]["minimumSpecDepth"]
    pre["specDepthDecision"] = {
        "requiredDepth": pre["complexity"]["tier"],
        "minimumComponentLevels": ["macro", "meso", "micro"],
        "needsRepetitionSystems": spec["qualityContract"]["minimumSpecDepth"]["repetitionSystems"] > 0,
        "needsMaterialLocalOverrides": True,
        "needsMultipleReviewViews": True,
        "needsActionReadyHierarchy": True,
        "rationale": reasoning[0],
    }
    pre["unknownsToResolveBeforeImplementation"] = []
    pre["detailInventory"] = {
        "scanMethod": "component-zones",
        "targetMinDetails": pre["detailInventory"]["targetMinDetails"],
        "note": "Every identity-defining mark maps to a localFeature or material localOverride.",
        "details": details,
    }
    spec["qualityContract"]["definitionOfDone"] = definition
    spec["qualityContract"]["featureGroups"] = feature_groups
    spec["qualityTargets"]["mustMatch"] = definition[:4]
    spec["qualityTargets"]["reviewViewpoints"] = ["front", "three-quarter", "right", "rear"]


def author_drill(spec: dict) -> None:
    fill_assessment(
        spec,
        {
            "primaryType": "mining drill submersible",
            "primaryDomain": "object",
            "formLanguage": ["hard-surface", "mechanical", "sculptural"],
            "structureKind": ["compound object", "articulated assembly"],
            "motionPotential": ["whole-object transform", "articulated", "effect-emitter"],
            "materialFamilies": ["plastic", "metal", "glass-like"],
            "notes": "Hero vehicle from the GemCore Steam library capsule: yellow rounded hull, wraparound canopy, spiral drill, white blob pilot.",
        },
        {
            "silhouetteComplexity": 2,
            "componentCount": 3,
            "hierarchyDepth": 2,
            "repetitionDensity": 1,
            "materialLayerCount": 2,
            "localDetailDensity": 2,
            "occlusionRisk": 2,
            "actionReadinessNeed": 2,
        },
        [
            "The illustration is a compound mechanical vehicle (hull + canopy + spiral cone) with repeated indicator pills and a distinct glass/paint/metal split, which is complex rather than a single primitive.",
            "Hidden rear and underside are inferred from the comic construction, not photographed.",
        ],
        [
            {"id": "d-hull-bevel", "kind": "bevel", "region": {"x": 0.28, "y": 0.22, "width": 0.42, "height": 0.38}, "affects": ["silhouette", "highlight"], "scale": 0.05, "evidenceRef": "hull-body", "confidence": 0.88, "mapsTo": {"type": "localFeature", "ref": "hull-chamfer"}, "realization": "separate-geometry"},
            {"id": "d-panel-line", "kind": "linework", "region": {"x": 0.36, "y": 0.30, "width": 0.18, "height": 0.22}, "affects": ["albedo"], "scale": 0.02, "evidenceRef": "hatch-port", "confidence": 0.8, "mapsTo": {"type": "localFeature", "ref": "hull-panel-line"}, "realization": "separate-geometry"},
            {"id": "d-spiral", "kind": "groove", "region": {"x": 0.38, "y": 0.52, "width": 0.22, "height": 0.28}, "affects": ["albedo", "form"], "scale": 0.08, "evidenceRef": "drill-bit", "confidence": 0.92, "mapsTo": {"type": "localFeature", "ref": "spiral-flute"}, "realization": "separate-geometry"},
            {"id": "d-drill-gloss", "kind": "gloss", "region": {"x": 0.42, "y": 0.58, "width": 0.10, "height": 0.18}, "affects": ["roughness"], "scale": 0.04, "evidenceRef": "drill-bit", "confidence": 0.78, "mapsTo": {"type": "localOverride", "ref": "drill-highlight-streak"}, "realization": "map-only"},
            {"id": "d-canopy-rim", "kind": "contour", "region": {"x": 0.32, "y": 0.18, "width": 0.34, "height": 0.16}, "affects": ["silhouette"], "scale": 0.03, "evidenceRef": "canopy-glass", "confidence": 0.86, "mapsTo": {"type": "localFeature", "ref": "canopy-rim"}, "realization": "separate-geometry"},
            {"id": "d-port-groove", "kind": "groove", "region": {"x": 0.40, "y": 0.34, "width": 0.12, "height": 0.10}, "affects": ["form"], "scale": 0.03, "evidenceRef": "hatch-port", "confidence": 0.8, "mapsTo": {"type": "localFeature", "ref": "port-inset"}, "realization": "separate-geometry"},
            {"id": "d-pills", "kind": "emissive", "region": {"x": 0.24, "y": 0.36, "width": 0.10, "height": 0.08}, "affects": ["emissive"], "scale": 0.025, "evidenceRef": "indicator-pills", "confidence": 0.84, "mapsTo": {"type": "localOverride", "ref": "indicator-glow"}, "realization": "separate-geometry"},
            {"id": "d-outline", "kind": "contour", "region": {"x": 0.2, "y": 0.15, "width": 0.55, "height": 0.7}, "affects": ["silhouette"], "scale": 0.02, "evidenceRef": "full-object", "confidence": 0.95, "mapsTo": {"type": "localFeature", "ref": "toon-outline"}, "realization": "separate-geometry"},
            {"id": "d-cheeks", "kind": "decal", "region": {"x": 0.44, "y": 0.22, "width": 0.08, "height": 0.06}, "affects": ["albedo"], "scale": 0.02, "evidenceRef": "pilot", "confidence": 0.8, "mapsTo": {"type": "localFeature", "ref": "pilot-cheeks"}, "realization": "separate-geometry"},
            {"id": "d-collar-seam", "kind": "seam", "region": {"x": 0.38, "y": 0.48, "width": 0.22, "height": 0.08}, "affects": ["form"], "scale": 0.03, "evidenceRef": "drill-collar", "confidence": 0.82, "mapsTo": {"type": "localFeature", "ref": "collar-seam"}, "realization": "separate-geometry"},
        ],
        [
            {"id": "yellow-hull-mass", "name": "Yellow rounded hull mass", "required": True, "qualityCriteria": ["Rounded rectangular hull reads as one chamfered volume, not a sharp cube.", "Front hatch port stays inset and red-accented."], "evidenceRefs": ["hull-body"], "failureModes": ["generic crate", "missing chamfer"]},
            {"id": "spiral-drill", "name": "Black-and-white spiral drill", "required": True, "qualityCriteria": ["Cone tapers to a point.", "Helical black/white bands wrap the cone rather than a flat stripe."], "evidenceRefs": ["drill-bit"], "failureModes": ["smooth grey cone", "UV-mapped photograph of the illustration"]},
            {"id": "canopy-pilot", "name": "Wrap canopy and blob pilot", "required": True, "qualityCriteria": ["Glassy wrap sits on top of the hull.", "Pilot is a white sphere with two dot eyes and pink cheeks."], "evidenceRefs": ["canopy-glass", "pilot"], "failureModes": ["empty cabin", "humanoid figure"]},
        ],
        [
            "From a three-quarter diving camera the yellow hull, wrap canopy, and spiral cone match the library-capsule silhouette.",
            "Pilot blob with pink cheeks is readable through the glass.",
            "Indicator pills emit, drill can spin about its axis, and every macro/meso part is a named pivot.",
            "Cel outline and flat fills are used; photographic texture projection is not.",
        ],
    )
    apply_common(
        spec,
        suitability="conditional",
        scores={"object_isolation": 2, "silhouette_readability": 3, "depth_inference": 2, "primitive_decomposition": 3, "material_procedurality": 2, "occlusion_risk": 2, "interaction_fit": 2},
        silhouette={
            "boundingShape": "rounded vertical capsule: boxy hull over a downward cone",
            "aspectRatios": ["height:width ~ 2.1", "hull depth slightly less than width"],
            "symmetry": "approximate bilateral about the diving axis, illustration is 3/4 so the far side is inferred",
            "dominantCurves": ["hull chamfer", "canopy ellipse", "conical drill taper", "helical flute"],
            "negativeSpaces": ["canopy interior around the pilot", "gap at the hull/drill collar"],
            "landmarks": ["wrap canopy", "front hatch", "spiral drill tip", "impact sparks"],
        },
        frame={"front": "+Z toward the three-quarter camera", "up": "+Y", "forward": "drill axis toward -Y", "scaleReference": "hull height = 1.0"},
        evidence=[
            {"id": "full-object", "view": "primary", "imageRegion": {"x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0, "units": "normalized"}, "observations": ["full library-capsule illustration"], "confidence": 0.8},
            {"id": "hull-body", "view": "primary", "imageRegion": {"x": 0.26, "y": 0.20, "width": 0.46, "height": 0.36, "units": "normalized"}, "observations": ["yellow chamfered hull"], "confidence": 0.86},
            {"id": "canopy-glass", "view": "primary", "imageRegion": {"x": 0.32, "y": 0.16, "width": 0.34, "height": 0.18, "units": "normalized"}, "observations": ["wrap glass"], "confidence": 0.84},
            {"id": "pilot", "view": "primary", "imageRegion": {"x": 0.42, "y": 0.20, "width": 0.12, "height": 0.10, "units": "normalized"}, "observations": ["white blob, dot eyes, pink cheeks"], "confidence": 0.88},
            {"id": "hatch-port", "view": "primary", "imageRegion": {"x": 0.38, "y": 0.32, "width": 0.16, "height": 0.12, "units": "normalized"}, "observations": ["inset rectangular port with red accent"], "confidence": 0.8},
            {"id": "drill-bit", "view": "primary", "imageRegion": {"x": 0.36, "y": 0.50, "width": 0.26, "height": 0.32, "units": "normalized"}, "observations": ["black/white spiral cone"], "confidence": 0.9},
            {"id": "drill-collar", "view": "primary", "imageRegion": {"x": 0.36, "y": 0.46, "width": 0.26, "height": 0.08, "units": "normalized"}, "observations": ["hull-to-drill join"], "confidence": 0.78},
            {"id": "indicator-pills", "view": "primary", "imageRegion": {"x": 0.22, "y": 0.34, "width": 0.12, "height": 0.10, "units": "normalized"}, "observations": ["red/pink circular lights"], "confidence": 0.82},
        ],
        lighting=[
            {"role": "key", "directionHint": [-0.4, 0.7, 0.5], "color": "#fff4d6", "intensity": 1.8, "notes": "High-key illustration lighting from upper left."},
            {"role": "fill", "directionHint": [0.6, 0.2, 0.4], "color": "#9ad7e8", "intensity": 0.45, "notes": "Cool teal cave fill."},
            {"role": "rim", "directionHint": [0.1, 0.2, -0.8], "color": "#ffe27a", "intensity": 0.7, "notes": "Yellow spark rim at the drill tip."},
            {"role": "ambient", "color": "#3d7f8c", "intensity": 0.55, "notes": "Teal environment. ACES filmic tone mapping, exposure 1.0, contact shadow on a dark ground plane."},
        ],
        risks=[
            "The reference is a 2D illustration in a busy scene, not an isolated product photo — silhouette IoU against the full frame will under-score a correctly built vehicle.",
            "Far side, rear, and underside are inferred from comic construction.",
            "Spiral flutes are a helical form; a UV stripe on a cone is an approximation if the helix is omitted.",
        ],
        assumptions=[
            "Hidden sides continue the same yellow hull and black/white spiral language.",
            "The vehicle is bilaterally symmetric about the diving axis even though the illustration is 3/4.",
            "Cel outline is part of the identity, implemented as inverted-hull geometry rather than a texture.",
        ],
    )
    hull_features = [
        feature("hull-chamfer", "bevel", "Soft chamfer on the yellow hull so the silhouette is rounded, not cubic.", "outer box edges", 0.05, 0.88),
        feature("hull-panel-line", "linework", "Dark inset panel line around the front hatch.", "front face", 0.015, 0.8),
        feature("toon-outline", "contour", "Thick black inverted-hull outline on every hero part.", "silhouette", 0.025, 0.95),
    ]
    spec["componentTree"] = [
        component(
            "hull", "Yellow hull", "box", None, [0.0, 0.18, 0.0], [0.92, 0.78, 0.72], "hull-paint",
            level="macro", role="body", importance=0.95, anim_role="root",
            sockets=[
                {"id": "drill-mount", "localPosition": [0.0, -0.42, 0.06]},
                {"id": "canopy-seat", "localPosition": [0.0, 0.38, 0.12]},
                {"id": "light-rail", "localPosition": [0.0, 0.02, 0.0]},
            ],
            local_features=hull_features,
            recipe_albedo=recipe("rgba(253, 233, 79, 1.0)", "rgba(236, 196, 42, 1.0)", "plastic", 0.9),
        ),
        component(
            "canopy", "Wrap canopy", "sphere", "hull", [0.0, 0.38, 0.16], [0.72, 0.42, 0.62], "canopy-glass",
            level="macro", role="canopy", importance=0.9, collider="sphere",
            local_features=[feature("canopy-rim", "contour", "Thick black rim where glass meets hull.", "glass/hull junction", 0.03, 0.86)],
            recipe_albedo=recipe("rgba(186, 230, 242, 0.55)", "rgba(255, 255, 255, 0.35)", "glass", 0.84),
        ),
        component(
            "drill-bit", "Spiral drill", "cone", "hull", [0.0, -0.72, 0.08], [0.42, 0.95, 0.42], "drill-metal",
            level="macro", role="tool", importance=0.96, anim_role="spin", collider="capsule",
            attach=attachment("drill-mount", [0.0, -0.36, 0.06], [0.0, -1.18, 0.10], 0.22, 0.02, "embed"),
            local_features=[
                feature("spiral-flute", "groove", "Helical black/white screw flute wrapping the cone.", "cone surface", 0.07, 0.92),
                feature("collar-seam", "seam", "Join ring where the cone meets the hull.", "proximal cone", 0.03, 0.82),
            ],
            recipe_albedo=recipe("rgba(18, 18, 20, 1.0)", "rgba(245, 245, 245, 1.0)", "metal", 0.88),
        ),
        component("canopy-frame", "Canopy frame", "torus", "hull", [0.0, 0.32, 0.14], [0.78, 0.08, 0.58], "hull-paint", level="meso", role="trim", recipe_albedo=recipe("rgba(20, 20, 22, 1.0)", "rgba(40, 40, 44, 1.0)", "plastic", 0.8)),
        component("hatch-panel", "Front hatch", "box", "hull", [0.0, 0.06, 0.38], [0.22, 0.28, 0.06], "hull-paint", level="meso", role="panel", local_features=[feature("port-inset", "groove", "Recessed rectangular port with a red inner plate.", "front hatch", 0.04, 0.8)], recipe_albedo=recipe("rgba(236, 196, 42, 1.0)", "rgba(220, 64, 64, 1.0)", "plastic", 0.82)),
        component("pilot", "Blob pilot", "sphere", "canopy", [0.0, 0.02, 0.04], [0.22, 0.22, 0.22], "pilot-vinyl", level="meso", role="occupant", collider="sphere", local_features=[feature("pilot-cheeks", "decal", "Pink circular cheeks on the white blob.", "face", 0.03, 0.84)], recipe_albedo=recipe("rgba(250, 250, 252, 1.0)", "rgba(244, 154, 176, 1.0)", "plastic", 0.9)),
        component("hull-collar", "Drill collar", "cylinder", "hull", [0.0, -0.38, 0.06], [0.36, 0.12, 0.36], "drill-metal", level="meso", role="collar", attach=attachment("drill-mount", [0.0, -0.30, 0.06], [0.0, -0.44, 0.06], 0.18, 0.18, "overlap"), recipe_albedo=recipe("rgba(24, 24, 28, 1.0)", "rgba(60, 60, 66, 1.0)", "metal", 0.8)),
        component("spark-emitter", "Impact sparks", "cone", "drill-bit", [0.0, -0.48, 0.0], [0.28, 0.22, 0.28], "spark-emissive", level="meso", role="emitter", attach=attachment("drill-mount", [0.0, -1.10, 0.10], [0.0, -1.28, 0.12], 0.12, 0.02, "butt"), recipe_albedo=recipe("rgba(255, 226, 122, 1.0)", "rgba(255, 176, 48, 1.0)", "unknown", 0.7)),
        component("cockpit-dash", "Cockpit dash", "box", "hull", [0.0, 0.22, 0.18], [0.28, 0.06, 0.16], "hull-paint", level="meso", role="interior"),
        component("tread-skirt", "Side skirt", "box", "hull", [0.0, -0.12, 0.0], [1.02, 0.16, 0.58], "hull-paint", level="meso", role="fairing"),
        component("front-port", "Red port plate", "box", "hatch-panel", [0.0, -0.02, 0.04], [0.10, 0.08, 0.02], "spark-emissive", level="meso", role="accent"),
        component("intake-vent", "Side intake", "box", "hull", [0.42, 0.04, 0.10], [0.08, 0.14, 0.18], "hull-paint", level="meso", role="vent"),
    ]
    spec["materials"] = [
        material("hull-paint", "Caterpillar yellow hull paint", "#FDE94F", ["#E8C42A", "#FFF7A0"], 0.42, 0.04, clearcoat=0.15, localOverrides=[{"id": "hatch-shadow", "region": "front inset", "roughness": 0.5, "color": "#E0B81C"}]),
        material("drill-metal", "Spiral drill metal", "#141416", ["#F5F5F5", "#2A2A30"], 0.22, 0.55, localOverrides=[{"id": "drill-highlight-streak", "region": "leading helical facet", "roughness": 0.08, "color": "#FFFFFF"}]),
        material("canopy-glass", "Wrap canopy glass", "#BAE6F2", ["#FFFFFF", "#7FB7C9"], 0.08, 0.0, transmission=0.55, thickness=0.12, ior=1.45, clearcoat=0.4),
        material("pilot-vinyl", "Pilot vinyl", "#FAFAFC", ["#F49AB0", "#111111"], 0.48, 0.0, localOverrides=[{"id": "cheek-blush", "region": "cheeks", "color": "#F49AB0"}]),
        material("spark-emissive", "Impact spark", "#FFE27A", ["#FFB030", "#FFFFFF"], 0.35, 0.0, emissive="#FFE27A", emissiveIntensity=2.4, localOverrides=[{"id": "indicator-glow", "region": "side pills", "emissive": "#FF4B4B", "roughness": 0.3}]),
    ]
    spec["repetitionSystems"] = [
        {
            "id": "indicator-pills",
            "name": "Side indicator pills",
            "level": "micro",
            "parent": "hull",
            "primitive": "sphere",
            "material": "spark-emissive",
            "count": 4,
            "instanceScale": [0.055, 0.04, 0.055],
            "placement": {"mode": "radial", "axis": [0, 1, 0], "radius": 0.95, "startAngleDeg": 20},
            "buildsGeometry": True,
            "realization": "instanced-geometry",
            "notes": "Red/pink circular lights on the yellow hull.",
        }
    ]
    spec["featureReviewTargets"] = [
        target("hull-diving-silhouette", "Yellow hull diving silhouette", "critical", ["blockout"], ["hull", "tread-skirt"], ["hull-body"]),
        target("spiral-cone-profile", "Spiral cone profile", "critical", ["blockout", "form-refinement"], ["drill-bit"], ["drill-bit"]),
        target("canopy-and-pilot", "Canopy wrap and blob pilot", "critical", ["structural-pass"], ["canopy", "pilot"], ["canopy-glass", "pilot"]),
        target("hatch-and-pills", "Hatch port and indicator pills", "important", ["structural-pass", "form-refinement"], ["hatch-panel", "front-port"], ["hatch-port", "indicator-pills"], 0.7),
        target("cel-paint-response", "Cel paint, glass, and spiral albedo", "critical", ["material-pass", "surface-pass"], ["hull", "drill-bit", "canopy"], ["full-object"], 0.75),
        target("spark-and-outline", "Impact sparks and toon outline", "important", ["lighting-pass"], ["spark-emitter"], ["full-object"], 0.68),
        target("spin-socket-ready", "Drill spin pivot and sockets", "important", ["interaction-pass"], ["drill-bit", "hull"], ["drill-collar"], 0.7),
    ]


def author_crystals(spec: dict) -> None:
    fill_assessment(
        spec,
        {
            "primaryType": "crystalline ore cluster",
            "primaryDomain": "object",
            "formLanguage": ["organic", "sculptural", "hard-surface"],
            "structureKind": ["compound object", "repeated modules"],
            "motionPotential": ["static prop", "destructible", "effect-emitter"],
            "materialFamilies": ["stone", "mixed"],
            "notes": "Purple jagged host rock with golden-yellow crystal spikes from the GemCore library capsule.",
        },
        {
            "silhouetteComplexity": 2,
            "componentCount": 2,
            "hierarchyDepth": 1,
            "repetitionDensity": 2,
            "materialLayerCount": 2,
            "localDetailDensity": 2,
            "occlusionRisk": 1,
            "actionReadinessNeed": 1,
        },
        [
            "A host rock plus a family of repeated crystal spikes is a moderate compound object with one repetition system.",
            "Spike directions are only known from the illustrated front; backsides are inferred as similar facets.",
        ],
        [
            {"id": "c-rock-jag", "kind": "ridge", "region": {"x": 0.05, "y": 0.68, "width": 0.5, "height": 0.28}, "affects": ["silhouette"], "scale": 0.12, "evidenceRef": "host-rock", "confidence": 0.84, "mapsTo": {"type": "localFeature", "ref": "rock-jag"}, "realization": "separate-geometry"},
            {"id": "c-facet", "kind": "bevel", "region": {"x": 0.18, "y": 0.62, "width": 0.22, "height": 0.2}, "affects": ["highlight"], "scale": 0.04, "evidenceRef": "gold-spikes", "confidence": 0.82, "mapsTo": {"type": "localFeature", "ref": "crystal-facet"}, "realization": "separate-geometry"},
            {"id": "c-gloss", "kind": "gloss", "region": {"x": 0.22, "y": 0.60, "width": 0.12, "height": 0.1}, "affects": ["roughness"], "scale": 0.03, "evidenceRef": "gold-spikes", "confidence": 0.78, "mapsTo": {"type": "localOverride", "ref": "facet-spec"}, "realization": "map-only"},
            {"id": "c-root", "kind": "seam", "region": {"x": 0.16, "y": 0.74, "width": 0.2, "height": 0.08}, "affects": ["form"], "scale": 0.03, "evidenceRef": "host-rock", "confidence": 0.8, "mapsTo": {"type": "localFeature", "ref": "spike-root"}, "realization": "separate-geometry"},
            {"id": "c-outline", "kind": "contour", "region": {"x": 0.04, "y": 0.62, "width": 0.55, "height": 0.34}, "affects": ["silhouette"], "scale": 0.02, "evidenceRef": "full-object", "confidence": 0.9, "mapsTo": {"type": "localFeature", "ref": "toon-outline"}, "realization": "separate-geometry"},
            {"id": "c-emissive", "kind": "emissive", "region": {"x": 0.20, "y": 0.58, "width": 0.16, "height": 0.12}, "affects": ["emissive"], "scale": 0.04, "evidenceRef": "gold-spikes", "confidence": 0.74, "mapsTo": {"type": "localOverride", "ref": "crystal-glow"}, "realization": "map-only"},
        ],
        [
            {"id": "purple-host", "name": "Purple host rock mass", "required": True, "qualityCriteria": ["Jagged low-poly mass, not a sphere.", "Magenta/purple cel fill with black outline."], "evidenceRefs": ["host-rock"], "failureModes": ["smooth boulder", "grey rock"]},
            {"id": "gold-spikes", "name": "Golden crystal spikes", "required": True, "qualityCriteria": ["Elongated faceted spikes grow out of the host.", "Yellow albedo distinct from hull yellow."], "evidenceRefs": ["gold-spikes"], "failureModes": ["identical cones in a grid", "textured photo cards"]},
            {"id": "cluster-density", "name": "Irregular cluster density", "required": True, "qualityCriteria": ["Spike directions vary.", "Smaller shards instance around the three hero spikes."], "evidenceRefs": ["full-object"], "failureModes": ["one crystal", "perfect radial symmetry"]},
        ],
        [
            "Purple host rock plus golden spikes read as the illustrated ore cluster.",
            "Spikes are detachable fracture pieces; host remains a named pivot.",
            "Cel outline and flat fills; no photographic projection.",
        ],
    )
    apply_common(
        spec,
        suitability="conditional",
        scores={"object_isolation": 2, "silhouette_readability": 2, "depth_inference": 2, "primitive_decomposition": 3, "material_procedurality": 2, "occlusion_risk": 1, "interaction_fit": 2},
        silhouette={"boundingShape": "low irregular mound with upward and outward spikes", "aspectRatios": ["width:height ~ 1.4"], "symmetry": "asymmetric cluster", "dominantCurves": ["sharp crystal edges", "jagged host silhouette"], "negativeSpaces": ["gaps between spikes"], "landmarks": ["longest gold spike", "purple host mass"]},
        frame={"front": "+Z", "up": "+Y", "scaleReference": "host width = 1.4"},
        evidence=[
            {"id": "full-object", "view": "primary", "imageRegion": {"x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0, "units": "normalized"}, "observations": ["library capsule"], "confidence": 0.75},
            {"id": "host-rock", "view": "primary", "imageRegion": {"x": 0.04, "y": 0.66, "width": 0.52, "height": 0.3, "units": "normalized"}, "observations": ["purple jagged host"], "confidence": 0.84},
            {"id": "gold-spikes", "view": "primary", "imageRegion": {"x": 0.14, "y": 0.56, "width": 0.32, "height": 0.26, "units": "normalized"}, "observations": ["yellow crystals"], "confidence": 0.86},
        ],
        lighting=[
            {"role": "key", "directionHint": [-0.3, 0.8, 0.4], "color": "#fff1d0", "intensity": 1.6},
            {"role": "fill", "directionHint": [0.5, 0.2, 0.3], "color": "#7ac4c8", "intensity": 0.4},
            {"role": "rim", "directionHint": [0.0, 0.1, -0.7], "color": "#e8b4ff", "intensity": 0.5},
            {"role": "ambient", "color": "#3d7f8c", "intensity": 0.5, "notes": "ACES filmic tone mapping, exposure 1.0, contact shadow under the host rock."},
        ],
        risks=["Cluster is cropped from a scene that also contains the drill; isolation is approximate.", "Exact spike count is illustration-specific and is reconstructed as a representative cluster."],
        assumptions=["Unseen back facets continue the same purple/gold language.", "Smaller shards may be instanced rather than hero-modelled."],
    )
    spec["componentTree"] = [
        component("host-rock", "Purple host rock", "sphere", None, [0.0, 0.0, 0.0], [1.4, 0.72, 1.05], "host-stone", level="macro", role="body", importance=0.92, collider="sphere", sockets=[{"id": "spike-bed", "localPosition": [0.0, 0.22, 0.0]}], local_features=[feature("rock-jag", "ridge", "Jagged displaced silhouette on the host mass.", "outer surface", 0.1, 0.84), feature("toon-outline", "contour", "Black outline.", "silhouette", 0.02, 0.9)], recipe_albedo=recipe("rgba(191, 102, 207, 1.0)", "rgba(124, 58, 162, 1.0)", "stone", 0.86)),
        component("crystal-cluster", "Crystal bed", "box", "host-rock", [0.0, 0.18, 0.0], [0.4, 0.12, 0.4], "gold-crystal", level="macro", role="cluster", sockets=[{"id": "spike-a", "localPosition": [-0.12, 0.08, 0.04]}, {"id": "spike-b", "localPosition": [0.1, 0.1, -0.06]}, {"id": "spike-c", "localPosition": [0.02, 0.12, 0.14]}]),
        component("crystal-a", "Hero crystal A", "cone", "crystal-cluster", [-0.12, 0.42, 0.04], [0.22, 0.7, 0.22], "gold-crystal", level="meso", role="crystal", importance=0.9, breakable=True, attach=attachment("spike-a", [-0.12, 0.08, 0.04], [-0.18, 0.72, 0.08], 0.11, 0.01, "embed"), local_features=[feature("crystal-facet", "bevel", "Hard facet planes on the gold spike.", "lateral faces", 0.04, 0.82), feature("spike-root", "seam", "Spike embedded in the host.", "base", 0.03, 0.8)], recipe_albedo=recipe("rgba(255, 213, 79, 1.0)", "rgba(232, 176, 32, 1.0)", "stone", 0.85)),
        component("crystal-b", "Hero crystal B", "cone", "crystal-cluster", [0.12, 0.36, -0.08], [0.16, 0.52, 0.16], "gold-crystal", level="meso", role="crystal", breakable=True, attach=attachment("spike-b", [0.1, 0.1, -0.06], [0.22, 0.58, -0.16], 0.08, 0.01, "embed"), recipe_albedo=recipe("rgba(255, 213, 79, 1.0)", "rgba(232, 176, 32, 1.0)", "stone", 0.82)),
        component("crystal-c", "Hero crystal C", "cone", "crystal-cluster", [0.04, 0.3, 0.18], [0.14, 0.4, 0.14], "gold-crystal", level="meso", role="crystal", breakable=True, attach=attachment("spike-c", [0.02, 0.12, 0.14], [0.06, 0.48, 0.28], 0.07, 0.01, "embed"), recipe_albedo=recipe("rgba(255, 213, 79, 1.0)", "rgba(232, 176, 32, 1.0)", "stone", 0.8)),
        component("geode-pocket", "Geode pocket", "sphere", "host-rock", [0.18, -0.04, 0.16], [0.28, 0.18, 0.22], "host-stone", level="meso", role="bulge", collider="sphere"),
    ]
    spec["materials"] = [
        material("host-stone", "Magenta host rock", "#BF66CF", ["#7C3AA2", "#E2A4F0"], 0.62, 0.02, localOverrides=[{"id": "root-shadow", "region": "spike roots", "color": "#7C3AA2", "roughness": 0.7}]),
        material("gold-crystal", "Golden crystal", "#FFD54F", ["#E8B020", "#FFF4B0"], 0.18, 0.08, emissive="#FFD54F", emissiveIntensity=0.35, localOverrides=[{"id": "facet-spec", "region": "leading facets", "roughness": 0.06, "color": "#FFF4B0"}, {"id": "crystal-glow", "region": "core", "emissive": "#FFE27A"}]),
    ]
    spec["repetitionSystems"] = [
        {
            "id": "shard-spray",
            "name": "Small crystal shards",
            "level": "micro",
            "parent": "host-rock",
            "primitive": "cone",
            "material": "gold-crystal",
            "count": 8,
            "instanceScale": [0.06, 0.16, 0.06],
            "placement": {"mode": "radial", "axis": [0, 1, 0], "radius": 0.7, "startAngleDeg": 15},
            "buildsGeometry": True,
            "realization": "instanced-geometry",
        }
    ]
    spec["featureReviewTargets"] = [
        target("host-mass", "Purple host mass", "critical", ["blockout"], ["host-rock"], ["host-rock"]),
        target("spike-directions", "Hero spike directions", "critical", ["blockout", "structural-pass"], ["crystal-a", "crystal-b", "crystal-c"], ["gold-spikes"]),
        target("facet-cel-fill", "Faceted gold cel fill", "critical", ["material-pass"], ["crystal-a"], ["gold-spikes"], 0.75),
        target("shard-scatter", "Instanced shard scatter", "important", ["form-refinement"], ["host-rock"], ["full-object"], 0.68),
        target("break-groups", "Detachable crystal fracture groups", "important", ["interaction-pass"], ["crystal-a", "crystal-b", "crystal-c"], ["gold-spikes"], 0.7),
    ]


def author_craft(spec: dict) -> None:
    fill_assessment(
        spec,
        {
            "primaryType": "top-down mining drill craft",
            "primaryDomain": "object",
            "formLanguage": ["hard-surface", "mechanical"],
            "structureKind": ["compound object"],
            "motionPotential": ["whole-object transform", "articulated", "effect-emitter"],
            "materialFamilies": ["plastic", "metal"],
            "notes": "In-game pixel-art miner: compact cyan-grey box hull, conical drill, rear thruster flame. Stylized 3D translation of a 2D sprite, not a photogrammetric rebuild.",
        },
        {
            "silhouetteComplexity": 1,
            "componentCount": 2,
            "hierarchyDepth": 1,
            "repetitionDensity": 1,
            "materialLayerCount": 2,
            "localDetailDensity": 1,
            "occlusionRisk": 1,
            "actionReadinessNeed": 2,
        },
        [
            "A box hull plus cone drill plus thruster is a moderate game-prop with a shallow hierarchy.",
            "Pixel-art source cannot support manufacturing-grade surface detail; the quality bar is stylized readable craft, not illustration fidelity of the marketing drill.",
        ],
        [
            {"id": "m-hull-round", "kind": "bevel", "region": {"x": 0.42, "y": 0.40, "width": 0.16, "height": 0.16}, "affects": ["silhouette"], "scale": 0.04, "evidenceRef": "craft-body", "confidence": 0.7, "mapsTo": {"type": "localFeature", "ref": "hull-round"}, "realization": "separate-geometry"},
            {"id": "m-drill", "kind": "groove", "region": {"x": 0.46, "y": 0.52, "width": 0.08, "height": 0.12}, "affects": ["form"], "scale": 0.05, "evidenceRef": "craft-drill", "confidence": 0.74, "mapsTo": {"type": "localFeature", "ref": "pixel-spiral"}, "realization": "separate-geometry"},
            {"id": "m-flame", "kind": "emissive", "region": {"x": 0.46, "y": 0.32, "width": 0.08, "height": 0.1}, "affects": ["emissive"], "scale": 0.06, "evidenceRef": "thruster", "confidence": 0.8, "mapsTo": {"type": "localOverride", "ref": "flame-core"}, "realization": "separate-geometry"},
            {"id": "m-outline", "kind": "contour", "region": {"x": 0.4, "y": 0.36, "width": 0.2, "height": 0.28}, "affects": ["silhouette"], "scale": 0.02, "evidenceRef": "craft-body", "confidence": 0.78, "mapsTo": {"type": "localFeature", "ref": "pixel-outline"}, "realization": "separate-geometry"},
            {"id": "m-rivet", "kind": "fastener", "region": {"x": 0.44, "y": 0.44, "width": 0.12, "height": 0.08}, "affects": ["form"], "scale": 0.02, "evidenceRef": "craft-body", "confidence": 0.6, "mapsTo": {"type": "localFeature", "ref": "hull-rivet"}, "realization": "separate-geometry"},
            {"id": "m-glow", "kind": "gloss", "region": {"x": 0.43, "y": 0.42, "width": 0.12, "height": 0.1}, "affects": ["roughness"], "scale": 0.03, "evidenceRef": "craft-body", "confidence": 0.65, "mapsTo": {"type": "localOverride", "ref": "hull-sheen"}, "realization": "map-only"},
        ],
        [
            {"id": "box-hull", "name": "Compact box hull", "required": True, "qualityCriteria": ["Rounded box mass readable from above.", "Cyan/grey cel fill, not the marketing yellow."], "evidenceRefs": ["craft-body"], "failureModes": ["yellow marketing rig reused", "sphere"]},
            {"id": "forward-drill", "name": "Forward conical drill", "required": True, "qualityCriteria": ["Cone on the forward axis.", "Dark spiral suggestion."], "evidenceRefs": ["craft-drill"], "failureModes": ["missing drill"]},
            {"id": "rear-thrust", "name": "Rear thruster flame", "required": True, "qualityCriteria": ["Emissive orange/yellow cone opposite the drill."], "evidenceRefs": ["thruster"], "failureModes": ["no propulsion cue"]},
        ],
        [
            "Stylized 3D craft matches the in-game pixel silhouette: box hull, forward drill, rear flame.",
            "Named pivots for hull, drill spin, and thruster.",
            "This is a game-prop translation of low-resolution pixel art, not a marketing-illustration rebuild.",
        ],
    )
    apply_common(
        spec,
        suitability="conditional",
        scores={"object_isolation": 1, "silhouette_readability": 2, "depth_inference": 1, "primitive_decomposition": 3, "material_procedurality": 2, "occlusion_risk": 1, "interaction_fit": 3},
        silhouette={"boundingShape": "short box with a forward cone and rear flame", "aspectRatios": ["length:width ~ 1.6"], "symmetry": "bilateral about the drill axis", "dominantCurves": ["hull round", "cone taper"], "negativeSpaces": [], "landmarks": ["drill", "thruster flame"]},
        frame={"front": "+Z drill forward", "up": "+Y", "scaleReference": "hull length = 1.0"},
        evidence=[
            {"id": "full-object", "view": "primary", "imageRegion": {"x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0, "units": "normalized"}, "observations": ["gameplay screenshot"], "confidence": 0.6},
            {"id": "craft-body", "view": "primary", "imageRegion": {"x": 0.40, "y": 0.38, "width": 0.20, "height": 0.18, "units": "normalized"}, "observations": ["compact hull in the pink work-light"], "confidence": 0.7},
            {"id": "craft-drill", "view": "primary", "imageRegion": {"x": 0.45, "y": 0.50, "width": 0.10, "height": 0.12, "units": "normalized"}, "observations": ["forward drill"], "confidence": 0.68},
            {"id": "thruster", "view": "primary", "imageRegion": {"x": 0.44, "y": 0.30, "width": 0.12, "height": 0.10, "units": "normalized"}, "observations": ["rear flame"], "confidence": 0.72},
        ],
        lighting=[
            {"role": "key", "directionHint": [0.0, -0.2, 0.2], "color": "#f4b7e2", "intensity": 1.4, "notes": "Pink work-light from the gameplay screenshot."},
            {"role": "fill", "directionHint": [0.4, 0.6, 0.2], "color": "#6a4a88", "intensity": 0.3},
            {"role": "rim", "directionHint": [0.0, 0.1, -1.0], "color": "#ffb24a", "intensity": 0.8, "notes": "Thruster contribution."},
            {"role": "ambient", "color": "#1a0a1a", "intensity": 0.35, "notes": "ACES filmic tone mapping, exposure 0.9, soft contact shadow on the cave floor."},
        ],
        risks=["Gameplay still is a scene under a large glow; object isolation is weak.", "Pixel art hides almost all meso hardware — rivets and panels are inferred."],
        assumptions=["The 3D craft is a readable translation of the sprite, not a 1:1 pixel extrusion.", "Colour is cyan/grey like the in-game craft, not the yellow marketing vehicle."],
    )
    spec["componentTree"] = [
        component("craft-body", "Craft hull", "box", None, [0.0, 0.0, 0.0], [0.7, 0.38, 0.9], "craft-paint", level="macro", role="body", importance=0.93, anim_role="root", sockets=[{"id": "drill-nose", "localPosition": [0.0, 0.0, 0.48]}, {"id": "thrust-port", "localPosition": [0.0, 0.0, -0.48]}], local_features=[feature("hull-round", "bevel", "Rounded box hull.", "outer edges", 0.04, 0.74), feature("pixel-outline", "contour", "Chunky black outline.", "silhouette", 0.03, 0.8), feature("hull-rivet", "fastener", "Tiny hull fasteners along the side rail.", "side", 0.015, 0.6)], recipe_albedo=recipe("rgba(120, 196, 210, 1.0)", "rgba(72, 122, 138, 1.0)", "plastic", 0.76)),
        component("craft-drill", "Forward drill", "cone", "craft-body", [0.0, 0.0, 0.72], [0.22, 0.22, 0.55], "craft-metal", level="macro", role="tool", importance=0.9, anim_role="spin", attach=attachment("drill-nose", [0.0, 0.0, 0.42], [0.0, 0.0, 0.98], 0.12, 0.015, "embed"), local_features=[feature("pixel-spiral", "groove", "Dark helical suggestion on the cone.", "cone", 0.04, 0.7)], recipe_albedo=recipe("rgba(36, 36, 40, 1.0)", "rgba(160, 160, 168, 1.0)", "metal", 0.74)),
        component("thruster-bell", "Thruster bell", "cylinder", "craft-body", [0.0, 0.0, -0.48], [0.18, 0.18, 0.16], "craft-metal", level="meso", role="nozzle", attach=attachment("thrust-port", [0.0, 0.0, -0.42], [0.0, 0.0, -0.56], 0.09, 0.07, "butt"), recipe_albedo=recipe("rgba(48, 48, 54, 1.0)", "rgba(24, 24, 28, 1.0)", "metal", 0.7)),
        component("thruster-flame", "Thruster flame", "cone", "thruster-bell", [0.0, 0.0, -0.22], [0.16, 0.16, 0.42], "flame-emissive", level="meso", role="emitter", attach=attachment("thrust-port", [0.0, 0.0, -0.56], [0.0, 0.0, -0.98], 0.08, 0.01, "butt"), recipe_albedo=recipe("rgba(255, 176, 48, 1.0)", "rgba(255, 226, 122, 1.0)", "unknown", 0.72)),
        component("canopy-bar", "Sensor bar", "box", "craft-body", [0.0, 0.16, 0.08], [0.28, 0.08, 0.22], "craft-paint", level="meso", role="sensor"),
        component("side-rail", "Side rail", "box", "craft-body", [0.0, -0.06, 0.0], [0.82, 0.08, 0.7], "craft-paint", level="meso", role="fairing"),
    ]
    spec["materials"] = [
        material("craft-paint", "Cyan hull paint", "#78C4D2", ["#487A8A", "#D2F1F6"], 0.46, 0.05, localOverrides=[{"id": "hull-sheen", "region": "top deck", "roughness": 0.28, "color": "#D2F1F6"}]),
        material("craft-metal", "Dark drill metal", "#242428", ["#A0A0A8", "#111114"], 0.28, 0.6),
        material("flame-emissive", "Thruster flame", "#FFB030", ["#FFE27A", "#FF6A00"], 0.4, 0.0, emissive="#FFB030", emissiveIntensity=2.8, localOverrides=[{"id": "flame-core", "region": "core", "emissive": "#FFE27A", "roughness": 0.2}]),
    ]
    spec["repetitionSystems"] = [
        {
            "id": "hull-rivets",
            "name": "Hull rivets",
            "level": "micro",
            "parent": "craft-body",
            "primitive": "cylinder",
            "material": "craft-metal",
            "count": 6,
            "instanceScale": [0.03, 0.02, 0.03],
            "placement": {"mode": "radial", "axis": [0, 1, 0], "radius": 0.38, "startAngleDeg": 0},
            "buildsGeometry": True,
            "realization": "instanced-geometry",
        }
    ]
    spec["featureReviewTargets"] = [
        target("box-plus-cone", "Box hull plus forward cone", "critical", ["blockout"], ["craft-body", "craft-drill"], ["craft-body", "craft-drill"]),
        target("rear-flame", "Rear thruster flame", "critical", ["structural-pass"], ["thruster-flame"], ["thruster"]),
        target("cyan-not-yellow", "Cyan in-game paint, not marketing yellow", "critical", ["material-pass"], ["craft-body"], ["craft-body"], 0.75),
        target("spin-and-thrust", "Drill spin and thrust sockets", "important", ["interaction-pass"], ["craft-drill", "thruster-bell"], ["full-object"], 0.7),
        target("pixel-outline", "Chunky outline readable from above", "important", ["form-refinement", "lighting-pass"], ["craft-body"], ["craft-body"], 0.68),
    ]


def main() -> None:
    jobs = [
        (ROOT / "drill" / "object-sculpt-spec.json", author_drill),
        (ROOT / "crystals" / "object-sculpt-spec.json", author_crystals),
        (ROOT / "miner-craft" / "object-sculpt-spec.json", author_craft),
    ]
    for path, author in jobs:
        spec = load(path)
        author(spec)
        dump(path, spec)
        assessment_path = path.parent / "assessment.json"
        dump(
            assessment_path,
            {
                "targetName": spec["targetName"],
                "sourceImage": spec["sourceImage"],
                "preSpecAssessment": spec["preSpecAssessment"],
                "qualityContract": spec.get("qualityContract", {}),
            },
        )
        print(f"authored {path}")
        print(f"authored {assessment_path}")


if __name__ == "__main__":
    main()

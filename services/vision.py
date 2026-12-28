import asyncio
import base64
from functools import lru_cache
from io import BytesIO
from pathlib import Path

import torch
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware
from transformers import AutoImageProcessor, AutoModelForDepthEstimation, AutoModelForObjectDetection

ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}
ROOT = Path(__file__).parent / "models"
LABELS = {"chair", "sofa", "bed", "diningtable", "pottedplant", "tvmonitor"}
app = FastAPI(title="SPATIA — analyse locale", version="1")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])
app.add_middleware(CORSMiddleware, allow_origins=list(ORIGINS), allow_methods=["POST"],
                   allow_headers=["Content-Type", "X-Spatia"])
slot = asyncio.Lock()


class Detection(BaseModel):
    kind: str
    score: float
    box: tuple[float, float, float, float]


class Analysis(BaseModel):
    objects: list[Detection]
    relative_depth_png: str


@lru_cache(maxsize=2)
def model(name):
    cls = AutoModelForObjectDetection if name == "objects" else AutoModelForDepthEstimation
    folder = ROOT / name
    return (AutoImageProcessor.from_pretrained(folder, local_files_only=True),
            cls.from_pretrained(folder, local_files_only=True, use_safetensors=True).eval())


@torch.inference_mode()
def analyze(payload: bytes) -> Analysis:
    try:
        with Image.open(BytesIO(payload), formats=["WEBP"]) as src:
            if max(src.size) > 2400 or min(src.size) < 64 or src.is_animated:
                raise ValueError()
            image = src.convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Photo WebP fixe de 64 à 2 400 px requise.") from exc

    processor, detector = model("objects")
    output = detector(**processor(images=image, return_tensors="pt"))
    result = processor.post_process_object_detection(output, threshold=0.55, target_sizes=[(1, 1)])[0]
    objects = []
    for label, score, box in zip(result["labels"], result["scores"], result["boxes"]):
        kind = detector.config.id2label[int(label)]
        if kind in LABELS:
            objects.append(Detection(kind=kind, score=round(float(score), 3), box=box.clamp(0, 1).tolist()))

    processor, depth = model("depth")
    # Bound the long edge even for panoramic inputs.
    field = depth(**processor(images=image, return_tensors="pt", keep_aspect_ratio=False)).predicted_depth[0]
    near = (field - field.min()) / (field.max() - field.min()).clamp_min(1e-6)
    preview = Image.fromarray((near * 255).byte().numpy())
    buf = BytesIO()
    preview.save(buf, format="PNG")
    return Analysis(objects=objects[:30], relative_depth_png=base64.b64encode(buf.getvalue()).decode())


@app.get("/health")
def health():
    return {"models_present": all((ROOT / name / "model.safetensors").is_file() for name in ("objects", "depth"))}


@app.post("/v1/analysis")
async def analysis(request: Request) -> Analysis:
    if request.headers.get("origin") not in ORIGINS or request.headers.get("x-spatia") != "studio":
        raise HTTPException(403)
    if request.headers.get("content-type") != "image/webp":
        raise HTTPException(415)
    if slot.locked():
        raise HTTPException(429, "Une analyse est déjà en cours.")
    async with slot:
        payload = bytearray()
        async for chunk in request.stream():
            if len(payload) + len(chunk) > 5 * 1024**2:
                raise HTTPException(413)
            payload.extend(chunk)
        return await asyncio.to_thread(analyze, bytes(payload))

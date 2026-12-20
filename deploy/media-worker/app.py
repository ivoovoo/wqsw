import os
import uuid
from pathlib import Path
from typing import Optional

import imageio.v2 as imageio
import numpy as np
import scipy.io.wavfile
import torch
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel

app = FastAPI(title="WQSW Local Media Worker (No External API)")

OUTPUT_DIR = Path("/worker/outputs")
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
DTYPE = torch.float16 if DEVICE == "cuda" else torch.float32

IMAGE_MODEL_ID = os.environ.get("LOCAL_IMAGE_MODEL", "stabilityai/sdxl-turbo")
MUSIC_MODEL_ID = os.environ.get("LOCAL_MUSIC_MODEL", "facebook/musicgen-small")
VIDEO_MODEL_ID = os.environ.get("LOCAL_VIDEO_MODEL", "Wan-AI/Wan2.1-T2V-1.3B-Diffusers")

_img_pipe = None
_music_processor = None
_music_model = None
_video_pipe = None


def get_image_pipe():
    global _img_pipe
    if _img_pipe is None:
        from diffusers import AutoPipelineForText2Image
        _img_pipe = AutoPipelineForText2Image.from_pretrained(
            IMAGE_MODEL_ID,
            torch_dtype=DTYPE,
            variant="fp16" if DEVICE == "cuda" else None,
        )
        _img_pipe.to(DEVICE)
    return _img_pipe


def get_music_model():
    global _music_processor, _music_model
    if _music_model is None:
        from transformers import AutoProcessor, MusicgenForConditionalGeneration
        _music_processor = AutoProcessor.from_pretrained(MUSIC_MODEL_ID)
        _music_model = MusicgenForConditionalGeneration.from_pretrained(MUSIC_MODEL_ID).to(DEVICE)
    return _music_processor, _music_model


def get_video_pipe():
    global _video_pipe
    if _video_pipe is None and DEVICE == "cuda":
        from diffusers import WanPipeline
        _video_pipe = WanPipeline.from_pretrained(VIDEO_MODEL_ID, torch_dtype=torch.bfloat16)
        _video_pipe.to("cuda")
    return _video_pipe


class ImageReq(BaseModel):
    prompt: str
    style: str = "photorealistic"
    aspect_ratio: str = "16:9"


class MusicReq(BaseModel):
    prompt: str
    genre: str = "electronic"
    bpm: int = 112


class VideoReq(BaseModel):
    prompt: str
    duration_sec: int = 4
    aspect_ratio: str = "16:9"


@app.get("/health")
def health():
    return {
        "brand": "WQSW",
        "status": "ok",
        "device": DEVICE,
        "image_model": IMAGE_MODEL_ID,
        "music_model": MUSIC_MODEL_ID,
        "video_model": VIDEO_MODEL_ID if DEVICE == "cuda" else "local-keyframe-motion",
    }


@app.get("/files/{filename}")
def get_file(filename: str):
    safe = Path(filename).name
    target = OUTPUT_DIR / safe
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(target)


@app.post("/generate/image")
def generate_image(req: ImageReq):
    pipe = get_image_pipe()
    width, height = (768, 512) if req.aspect_ratio == "16:9" else (512, 768) if req.aspect_ratio == "9:16" else (512, 512)
    full_prompt = f"{req.prompt}, {req.style}, high detail, sharp focus, balanced lighting"
    result = pipe(
        prompt=full_prompt,
        num_inference_steps=4 if "turbo" in IMAGE_MODEL_ID.lower() else 16,
        guidance_scale=0.0 if "turbo" in IMAGE_MODEL_ID.lower() else 6.0,
        width=width,
        height=height,
    )
    img: Image.Image = result.images[0]
    fname = f"wqsw_img_{uuid.uuid4().hex[:10]}.png"
    img.save(OUTPUT_DIR / fname)
    return {"file_name": fname, "prompt_en": full_prompt}


@app.post("/generate/music")
def generate_music(req: MusicReq):
    processor, model = get_music_model()
    text = f"{req.prompt}, {req.genre}, {req.bpm} bpm, studio mix, clean mastering"
    inputs = processor(text=[text], padding=True, return_tensors="pt").to(DEVICE)
    audio_values = model.generate(**inputs, max_new_tokens=256)
    sampling_rate = model.config.audio_encoder.sampling_rate
    audio_np = audio_values[0, 0].cpu().numpy()
    fname = f"wqsw_music_{uuid.uuid4().hex[:10]}.wav"
    scipy.io.wavfile.write(OUTPUT_DIR / fname, rate=sampling_rate, data=audio_np)
    return {"file_name": fname, "title": req.prompt[:50]}


@app.post("/generate/video")
def generate_video(req: VideoReq):
    fname = f"wqsw_video_{uuid.uuid4().hex[:10]}.mp4"
    out_path = OUTPUT_DIR / fname
    fps = 16
    total_frames = max(24, min(req.duration_sec * fps, 96))

    video_pipe = get_video_pipe()
    if video_pipe is not None:
        from diffusers.utils import export_to_video
        output = video_pipe(
            prompt=req.prompt,
            negative_prompt="low quality, blurry, jitter, artifacts",
            height=480,
            width=832 if req.aspect_ratio == "16:9" else 480,
            num_frames=min(total_frames, 49),
            guidance_scale=5.0,
        ).frames[0]
        export_to_video(output, str(out_path), fps=fps)
        return {"file_name": fname}

    # CPU-совместимый локальный режим: рендерит базовый кадр SDXL-Turbo и плавное движение камеры в MP4
    pipe = get_image_pipe()
    base_img: Image.Image = pipe(
        prompt=f"{req.prompt}, cinematic still frame, volumetric light, sharp detail",
        num_inference_steps=4 if "turbo" in IMAGE_MODEL_ID.lower() else 12,
        guidance_scale=0.0 if "turbo" in IMAGE_MODEL_ID.lower() else 5.5,
        width=768,
        height=512,
    ).images[0]

    frames = []
    w, h = base_img.size
    for idx in range(total_frames):
        progress = idx / max(1, total_frames - 1)
        zoom = 1.0 + 0.14 * progress
        crop_w = int(w / zoom)
        crop_h = int(h / zoom)
        left = int((w - crop_w) * (0.35 + 0.3 * progress))
        top = int((h - crop_h) * 0.5)
        cropped = base_img.crop((left, top, left + crop_w, top + crop_h)).resize((640, 360), Image.Resampling.LANCZOS)
        frames.append(np.array(cropped))

    imageio.mimsave(str(out_path), frames, fps=fps)
    return {"file_name": fname}

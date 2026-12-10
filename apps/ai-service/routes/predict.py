"""Craft discovery prediction, embedding, and product indexing routes."""
import base64
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from models.schemas import (
    ProductIndexRequest,
    ProductIndexResponse,
    VisualSearchResponse,
)
from services.auth import verify_internal_api_key
from services.craft_matcher import (
    InvalidImageError,
    ModelUnavailableError,
    engine,
    match_craft_image,
)
from services.vision_engine import MAX_IMAGE_BYTES, fetch_image_bytes_for_indexing

router = APIRouter(tags=["Predict"])

_UPLOAD_CHUNK_SIZE = 64 * 1024


async def _read_bounded_upload(
    file: UploadFile,
    max_bytes: int = MAX_IMAGE_BYTES,
) -> bytes:
    """Read an uploaded file in bounded chunks, rejecting payloads > max_bytes with 413."""
    if file.size is not None and file.size > max_bytes:
        raise HTTPException(
            status_code=413,
            detail="Uploaded image exceeds the 5 MB limit.",
        )

    buffer = bytearray()
    while True:
        remaining = (max_bytes + 1) - len(buffer)
        if remaining <= 0:
            raise HTTPException(
                status_code=413,
                detail="Uploaded image exceeds the 5 MB limit.",
            )
        chunk = await file.read(min(_UPLOAD_CHUNK_SIZE, remaining))
        if not chunk:
            break
        buffer.extend(chunk)
        if len(buffer) > max_bytes:
            raise HTTPException(
                status_code=413,
                detail="Uploaded image exceeds the 5 MB limit.",
            )
    return bytes(buffer)


def _decode_base64_image(data_b64: str) -> bytes:
    raw = data_b64.split(",", 1)[-1].strip()
    try:
        decoded = base64.b64decode(raw, validate=True)
    except Exception as exc:
        raise InvalidImageError(f"Invalid base64 image payload: {exc}") from exc
    if len(decoded) > MAX_IMAGE_BYTES:
        raise InvalidImageError("Uploaded image exceeds the 5 MB limit.")
    return decoded


@router.post(
    "/predict",
    response_model=VisualSearchResponse,
    dependencies=[Depends(verify_internal_api_key)],
)
async def predict_craft(
    request: Request,
    file: Optional[UploadFile] = File(None),
    categoryHint: Optional[str] = Form(None),
    topK: int = Form(3),
):
    image_bytes: Optional[bytes] = None
    hint = categoryHint
    k = topK

    if file is not None:
        image_bytes = await _read_bounded_upload(file)
    elif request.headers.get("content-type", "").startswith("application/json"):
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Malformed JSON payload.") from exc
        if not isinstance(body, dict):
            raise HTTPException(status_code=400, detail="JSON payload must be an object.")
        b64 = body.get("imageBase64")
        if isinstance(b64, str) and b64.strip():
            try:
                image_bytes = _decode_base64_image(b64)
            except InvalidImageError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
        if isinstance(body.get("categoryHint"), str):
            hint = body["categoryHint"]
        if isinstance(body.get("topK"), int):
            k = body["topK"]

    try:
        return match_craft_image(
            image_bytes=image_bytes,
            category_hint=hint,
            top_k=k,
        )
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/embed", dependencies=[Depends(verify_internal_api_key)])
async def embed_image(file: UploadFile = File(...)):
    image_bytes = await _read_bounded_upload(file)
    try:
        vec = engine.preprocess_and_embed_image(image_bytes)
        return {
            "ok": True,
            "modelName": engine.model_identifier,
            "dimension": int(vec.shape[1]),
            "embedding": [round(float(x), 6) for x in vec[0].tolist()],
        }
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post(
    "/index-products",
    response_model=ProductIndexResponse,
    dependencies=[Depends(verify_internal_api_key)],
)
def index_products(payload: ProductIndexRequest):
    resolved_items = []
    skipped_fetch = 0
    for item in payload.items:
        raw = fetch_image_bytes_for_indexing(item.imageUrl, item.imageBase64)
        if raw is None:
            skipped_fetch += 1
            continue
        resolved_items.append((item.productId, raw))

    try:
        indexed_count, skipped_invalid = engine.index_products(resolved_items)
    except ModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return ProductIndexResponse(
        indexedCount=indexed_count,
        skippedCount=skipped_fetch + skipped_invalid,
        totalIndexedProducts=engine.indexed_product_count,
    )

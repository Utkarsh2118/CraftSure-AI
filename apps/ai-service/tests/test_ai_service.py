"""Integration & unit tests for the genuine CLIP + FAISS CraftSure AI service."""
import base64
import io
import os
import sys
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from main import app
from services.vision_engine import ModelUnavailableError, engine

client = TestClient(app)


def _make_png_bytes(color=(255, 255, 255), pattern: bool = False) -> bytes:
    img = Image.new("RGB", (224, 224), color=color)
    if pattern:
        pixels = img.load()
        for x in range(224):
            for y in range(224):
                if (x // 16 + y // 16) % 2 == 0:
                    pixels[x, y] = (190, 145, 70)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_health_endpoint_reports_model_metadata():
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["service"] == "craftsure-ai-inference"
    assert body["device"] == "cpu"
    assert "ViT-B-32" in body["modelName"]


def test_predict_rejects_missing_and_corrupted_images():
    missing_resp = client.post("/predict")
    assert missing_resp.status_code == 400

    corrupt_resp = client.post(
        "/predict",
        files={"file": ("broken.jpg", b"not-an-image-bytes", "image/jpeg")},
    )
    assert corrupt_resp.status_code == 400


def test_embed_generates_normalized_512d_clip_vector():
    png_bytes = _make_png_bytes(pattern=True)
    resp = client.post(
        "/embed",
        files={"file": ("pattern.png", png_bytes, "image/png")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["dimension"] == 512
    vec = np.array(body["embedding"], dtype="float32")
    assert vec.shape == (512,)
    assert abs(float(np.linalg.norm(vec)) - 1.0) < 1e-3


def test_blank_solid_image_is_rejected_as_out_of_distribution():
    blank_png = _make_png_bytes(color=(255, 255, 255), pattern=False)
    resp = client.post(
        "/predict",
        files={"file": ("blank.png", blank_png, "image/png")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "unsupported_or_inconclusive"
    assert body["rejectionReason"] == "out_of_distribution"
    assert body["topMatches"] == []
    assert "Visual similarity indicates stylistic match only" in body["disclaimer"]


def test_index_products_and_faiss_similarity_retrieval():
    sample_png = _make_png_bytes(color=(180, 120, 40), pattern=True)
    b64 = base64.b64encode(sample_png).decode("ascii")

    idx_resp = client.post(
        "/index-products",
        json={"items": [{"productId": "prod-faiss-test-01", "imageBase64": b64}]},
    )
    assert idx_resp.status_code == 200
    idx_body = idx_resp.json()
    assert idx_body["indexedCount"] == 1
    assert idx_body["totalIndexedProducts"] == 1

    query_vec = engine.preprocess_and_embed_image(sample_png)
    assert engine._product_index is not None
    scores, ids = engine._product_index.search(query_vec, 1)
    assert float(scores[0][0]) > 0.99
    assert int(ids[0][0]) == 0


def test_predict_returns_503_when_model_weights_unavailable():
    sample_png = _make_png_bytes(pattern=True)
    with patch.object(engine, "predict", side_effect=ModelUnavailableError("weights missing")):
        resp = client.post(
            "/predict",
            files={"file": ("craft.png", sample_png, "image/png")},
        )
        assert resp.status_code == 503
        assert "weights missing" in resp.json()["detail"]


def test_lifespan_warms_up_model_on_startup():
    with patch.object(engine, "ensure_loaded", return_value=None) as mock_load:
        with TestClient(app) as tc:
            resp = tc.get("/health")
            assert resp.status_code == 200
        mock_load.assert_called_once()


def test_lifespan_handles_warmup_failure_and_health_reports_degraded():
    with patch.object(engine, "ensure_loaded", side_effect=ModelUnavailableError("offline weights missing")):
        with patch.object(engine, "_model", None), patch.object(engine, "_craft_index", None), patch.object(
            engine, "_load_error", "offline weights missing"
        ):
            with TestClient(app) as tc:
                resp = tc.get("/health")
                assert resp.status_code == 200
                body = resp.json()
                assert body["status"] == "degraded"
                assert body["ready"] is False
                assert body["modelLoaded"] is False
                assert body["loadError"] == "offline weights missing"

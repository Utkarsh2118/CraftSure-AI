"""Integration & unit tests for the genuine CLIP + FAISS CraftSure AI service."""
import base64
import io
import os
import sys
from unittest.mock import MagicMock, patch

import httpcore
import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from main import app, resolve_allowed_cors_origins
from services.vision_engine import (
    MAX_IMAGE_BYTES,
    ModelUnavailableError,
    _PinnedIpSyncBackend,
    _SsrfSafeTransport,
    engine,
    fetch_image_bytes_for_indexing,
)

TEST_AI_KEY = "test-internal-ai-key-craftsure"
AUTH_HEADERS = {"X-Internal-API-Key": TEST_AI_KEY}

client = TestClient(app)


@pytest.fixture(autouse=True)
def _configure_test_ai_key(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_API_KEY", TEST_AI_KEY)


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
    missing_resp = client.post("/predict", headers=AUTH_HEADERS)
    assert missing_resp.status_code == 400

    corrupt_resp = client.post(
        "/predict",
        headers=AUTH_HEADERS,
        files={"file": ("broken.jpg", b"not-an-image-bytes", "image/jpeg")},
    )
    assert corrupt_resp.status_code == 400


def test_embed_generates_normalized_512d_clip_vector():
    png_bytes = _make_png_bytes(pattern=True)
    resp = client.post(
        "/embed",
        headers=AUTH_HEADERS,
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
        headers=AUTH_HEADERS,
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
        headers=AUTH_HEADERS,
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
            headers=AUTH_HEADERS,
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


# ── Phase 2 Security Tests ──────────────────────────────────────────────────


def test_auth_rejects_missing_and_invalid_key_across_protected_endpoints():
    png_bytes = _make_png_bytes(pattern=True)

    # Missing key -> 401
    assert client.post("/predict", files={"file": ("a.png", png_bytes, "image/png")}).status_code == 401
    assert client.post("/embed", files={"file": ("a.png", png_bytes, "image/png")}).status_code == 401
    assert client.post("/index-products", json={"items": []}).status_code == 401

    # Invalid key -> 401
    bad_headers = {"X-Internal-API-Key": "wrong-key"}
    assert (
        client.post("/predict", headers=bad_headers, files={"file": ("a.png", png_bytes, "image/png")}).status_code
        == 401
    )
    assert (
        client.post("/embed", headers=bad_headers, files={"file": ("a.png", png_bytes, "image/png")}).status_code
        == 401
    )
    assert client.post("/index-products", headers=bad_headers, json={"items": []}).status_code == 401

    # Public /health remains accessible without auth
    assert client.get("/health").status_code == 200


def test_auth_fails_closed_when_api_key_not_configured(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_API_KEY", raising=False)
    png_bytes = _make_png_bytes(pattern=True)

    resp = client.post(
        "/predict",
        headers=AUTH_HEADERS,
        files={"file": ("a.png", png_bytes, "image/png")},
    )
    assert resp.status_code == 503
    assert "not configured" in resp.json()["detail"]


def test_bounded_upload_rejects_oversized_files_with_413():
    oversized = b"x" * (MAX_IMAGE_BYTES + 1024)

    predict_resp = client.post(
        "/predict",
        headers=AUTH_HEADERS,
        files={"file": ("huge.png", oversized, "image/png")},
    )
    assert predict_resp.status_code == 413

    embed_resp = client.post(
        "/embed",
        headers=AUTH_HEADERS,
        files={"file": ("huge.png", oversized, "image/png")},
    )
    assert embed_resp.status_code == 413


def test_spoofed_content_length_cannot_bypass_bounded_upload():
    oversized = b"x" * (MAX_IMAGE_BYTES + 1024)
    resp = client.post(
        "/predict",
        headers={**AUTH_HEADERS, "Content-Length": "100"},
        files={"file": ("spoofed.png", oversized, "image/png")},
    )
    assert resp.status_code == 413


def test_malformed_json_on_predict_returns_400():
    resp = client.post(
        "/predict",
        headers={**AUTH_HEADERS, "Content-Type": "application/json"},
        content=b"{invalid-json",
    )
    assert resp.status_code == 400


def test_ssrf_blocks_localhost_private_ips_and_metadata():
    for bad_url in [
        "http://localhost:8000/secret.png",
        "http://127.0.0.1/secret.png",
        "http://10.0.0.1/internal.png",
        "http://192.168.1.10/internal.png",
        "http://172.16.5.4/internal.png",
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "file:///etc/passwd",
    ]:
        assert fetch_image_bytes_for_indexing(bad_url, None) is None


def test_ssrf_blocks_redirects_to_private_or_localhost():
    def _mock_getaddrinfo(host, *_args, **_kwargs):
        if host == "cdn.example.com":
            return [(2, 1, 6, "", ("93.184.216.34", 443))]
        if host == "localhost":
            return [(2, 1, 6, "", ("127.0.0.1", 80))]
        raise OSError("unexpected host")

    for redirect_target in ["http://10.0.0.5/admin.png", "http://localhost/admin.png"]:
        redirect_resp = MagicMock()
        redirect_resp.status_code = 302
        redirect_resp.headers = {"location": redirect_target}
        redirect_cm = MagicMock()
        redirect_cm.__enter__.return_value = redirect_resp
        redirect_cm.__exit__.return_value = False

        mock_client = MagicMock()
        mock_client.stream.return_value = redirect_cm
        mock_client_cm = MagicMock()
        mock_client_cm.__enter__.return_value = mock_client
        mock_client_cm.__exit__.return_value = False

        with patch("services.vision_engine.socket.getaddrinfo", side_effect=_mock_getaddrinfo):
            with patch("services.vision_engine.httpx.Client", return_value=mock_client_cm):
                assert fetch_image_bytes_for_indexing("https://cdn.example.com/craft.png", None) is None
                # Must stop after 1st hop and never stream the private redirect target
                assert mock_client.stream.call_count == 1


def test_ssrf_rejects_oversized_downloaded_image_and_allows_public_url():
    public_addr = [(2, 1, 6, "", ("93.184.216.34", 443))]

    # 1. Oversized streamed download -> None
    oversized_resp = MagicMock()
    oversized_resp.status_code = 200
    oversized_resp.headers = {}
    oversized_resp.iter_bytes.return_value = [b"a" * (MAX_IMAGE_BYTES + 1)]
    oversized_cm = MagicMock()
    oversized_cm.__enter__.return_value = oversized_resp
    oversized_cm.__exit__.return_value = False

    mock_client_big = MagicMock()
    mock_client_big.stream.return_value = oversized_cm
    mock_client_big_cm = MagicMock()
    mock_client_big_cm.__enter__.return_value = mock_client_big
    mock_client_big_cm.__exit__.return_value = False

    with patch("services.vision_engine.socket.getaddrinfo", return_value=public_addr):
        with patch("services.vision_engine.httpx.Client", return_value=mock_client_big_cm):
            assert fetch_image_bytes_for_indexing("https://cdn.example.com/huge.png", None) is None

    # 2. Valid public image URL -> returns bytes
    png_bytes = _make_png_bytes(pattern=True)
    ok_resp = MagicMock()
    ok_resp.status_code = 200
    ok_resp.headers = {"content-length": str(len(png_bytes))}
    ok_resp.iter_bytes.return_value = [png_bytes]
    ok_cm = MagicMock()
    ok_cm.__enter__.return_value = ok_resp
    ok_cm.__exit__.return_value = False

    mock_client_ok = MagicMock()
    mock_client_ok.stream.return_value = ok_cm
    mock_client_ok_cm = MagicMock()
    mock_client_ok_cm.__enter__.return_value = mock_client_ok
    mock_client_ok_cm.__exit__.return_value = False

    with patch("services.vision_engine.socket.getaddrinfo", return_value=public_addr):
        with patch("services.vision_engine.httpx.Client", return_value=mock_client_ok_cm):
            result = fetch_image_bytes_for_indexing("https://cdn.example.com/craft.png", None)
            assert result == png_bytes


def test_cors_restricts_origins_and_fails_closed_in_production(monkeypatch):
    # Approved dev default origin receives explicit allow-origin (never *)
    allowed_resp = client.options(
        "/health",
        headers={
            "Origin": "http://localhost:4000",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed_resp.headers.get("access-control-allow-origin") == "http://localhost:4000"
    assert allowed_resp.headers.get("access-control-allow-credentials") is None

    # Unapproved origin does not receive allow-origin
    blocked_resp = client.options(
        "/health",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert blocked_resp.headers.get("access-control-allow-origin") is None

    # Production without AI_CORS_ORIGINS fails closed
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("AI_CORS_ORIGINS", raising=False)
    assert resolve_allowed_cors_origins() == []

    # Wildcard entries are stripped
    monkeypatch.setenv("AI_CORS_ORIGINS", "*, https://api.craftsure.ai")
    assert resolve_allowed_cors_origins() == ["https://api.craftsure.ai"]


def test_pinned_ip_backend_connects_to_validated_ip_and_blocks_private():
    backend = _PinnedIpSyncBackend()
    public_addr = [(2, 1, 6, "", ("93.184.216.34", 443))]

    fake_stream = MagicMock(spec=httpcore.NetworkStream)
    with patch("services.vision_engine.socket.getaddrinfo", return_value=public_addr):
        with patch.object(httpcore.SyncBackend, "connect_tcp", return_value=fake_stream) as mock_super_connect:
            stream = backend.connect_tcp("cdn.example.com", 443, timeout=3.0)
            assert stream is fake_stream
            # Must connect directly to the pinned IP literal, never the hostname
            assert mock_super_connect.call_args[0][0] == "93.184.216.34"
            assert mock_super_connect.call_args[0][1] == 443

    # Private / loopback / metadata IPs must be rejected without connecting
    for bad_ip_addr in [
        [(2, 1, 6, "", ("127.0.0.1", 443))],
        [(2, 1, 6, "", ("10.0.0.1", 443))],
        [(2, 1, 6, "", ("169.254.169.254", 80))],
    ]:
        with patch("services.vision_engine.socket.getaddrinfo", return_value=bad_ip_addr):
            with patch.object(httpcore.SyncBackend, "connect_tcp") as mock_super_connect:
                with pytest.raises(httpcore.ConnectError):
                    backend.connect_tcp("rebind.example.com", 443)
                mock_super_connect.assert_not_called()


def test_ssrf_blocks_dns_rebinding_between_validation_and_connection():
    # 1st DNS call (pre-flight _validate_public_image_url) returns public IP
    # 2nd DNS call (connection-time _PinnedIpSyncBackend.connect_tcp) flips to loopback
    dns_responses = iter(
        [
            [(2, 1, 6, "", ("93.184.216.34", 443))],
            [(2, 1, 6, "", ("127.0.0.1", 443))],
        ]
    )

    with patch("services.vision_engine.socket.getaddrinfo", side_effect=lambda *a, **kw: next(dns_responses)):
        with patch.object(httpcore.SyncBackend, "connect_tcp") as mock_super_connect:
            result = fetch_image_bytes_for_indexing("https://rebind.example.com/craft.png", None)
            assert result is None
            # No fallback to hostname-based connection or private IP
            mock_super_connect.assert_not_called()


def test_ssrf_transport_preserves_tls_sni_and_host_header_while_pinning_ip():
    png_bytes = _make_png_bytes(pattern=True)
    http_response = (
        b"HTTP/1.1 200 OK\r\n"
        + f"Content-Length: {len(png_bytes)}\r\n".encode("ascii")
        + b"Connection: close\r\n\r\n"
        + png_bytes
    )

    captured_writes = bytearray()
    tls_calls = []

    class _FakeTlsStream(httpcore.NetworkStream):
        def __init__(self) -> None:
            self._offset = 0

        def read(self, max_bytes: int, timeout: float | None = None) -> bytes:
            chunk = http_response[self._offset : self._offset + max_bytes]
            self._offset += len(chunk)
            return chunk

        def write(self, buffer: bytes, timeout: float | None = None) -> None:
            captured_writes.extend(buffer)

        def close(self) -> None:
            return None

        def start_tls(
            self,
            ssl_context,
            server_hostname: str | None = None,
            timeout: float | None = None,
        ) -> httpcore.NetworkStream:
            tls_calls.append((ssl_context.check_hostname, server_hostname))
            return self

        def get_extra_info(self, info: str):
            return None

    public_addr = [(2, 1, 6, "", ("93.184.216.34", 443))]
    with patch("services.vision_engine.socket.getaddrinfo", return_value=public_addr):
        with patch.object(
            httpcore.SyncBackend, "connect_tcp", return_value=_FakeTlsStream()
        ) as mock_super_connect:
            result = fetch_image_bytes_for_indexing("https://cdn.example.com/craft.png", None)

    assert result == png_bytes
    # 1. TCP socket connected directly to pinned IP literal
    assert mock_super_connect.call_count == 1
    assert mock_super_connect.call_args[0][0] == "93.184.216.34"
    assert mock_super_connect.call_args[0][1] == 443
    # 2. TLS SNI & hostname verification used the original hostname with check_hostname=True
    assert tls_calls == [(True, "cdn.example.com")]
    # 3. HTTP Host header preserved the original hostname
    assert b"Host: cdn.example.com\r\n" in bytes(captured_writes)


def test_ssrf_safe_transport_disables_trust_env_and_enforces_verify_true():
    transport = _SsrfSafeTransport()
    try:
        assert isinstance(transport._pool._network_backend, _PinnedIpSyncBackend)
        assert transport._pool._ssl_context is not None
        assert transport._pool._ssl_context.check_hostname is True
    finally:
        transport.close()


def test_ssrf_blocks_https_to_http_redirect_downgrade_and_allows_https_redirect():
    public_addr = [(2, 1, 6, "", ("93.184.216.34", 443))]

    # 1. HTTPS -> HTTP downgrade must be rejected immediately after 1st hop
    downgrade_resp = MagicMock()
    downgrade_resp.status_code = 302
    downgrade_resp.headers = {"location": "http://cdn.example.com/craft.png"}
    downgrade_cm = MagicMock()
    downgrade_cm.__enter__.return_value = downgrade_resp
    downgrade_cm.__exit__.return_value = False

    mock_client_down = MagicMock()
    mock_client_down.stream.return_value = downgrade_cm
    mock_client_down_cm = MagicMock()
    mock_client_down_cm.__enter__.return_value = mock_client_down
    mock_client_down_cm.__exit__.return_value = False

    with patch("services.vision_engine.socket.getaddrinfo", return_value=public_addr):
        with patch("services.vision_engine.httpx.Client", return_value=mock_client_down_cm):
            assert fetch_image_bytes_for_indexing("https://cdn.example.com/start.png", None) is None
            assert mock_client_down.stream.call_count == 1

    # 2. HTTPS -> HTTPS public redirect remains allowed
    png_bytes = _make_png_bytes(pattern=True)
    redirect_resp = MagicMock()
    redirect_resp.status_code = 302
    redirect_resp.headers = {"location": "https://cdn2.example.com/craft.png"}
    redirect_cm = MagicMock()
    redirect_cm.__enter__.return_value = redirect_resp
    redirect_cm.__exit__.return_value = False

    ok_resp = MagicMock()
    ok_resp.status_code = 200
    ok_resp.headers = {"content-length": str(len(png_bytes))}
    ok_resp.iter_bytes.return_value = [png_bytes]
    ok_cm = MagicMock()
    ok_cm.__enter__.return_value = ok_resp
    ok_cm.__exit__.return_value = False

    mock_client_ok = MagicMock()
    mock_client_ok.stream.side_effect = [redirect_cm, ok_cm]
    mock_client_ok_cm = MagicMock()
    mock_client_ok_cm.__enter__.return_value = mock_client_ok
    mock_client_ok_cm.__exit__.return_value = False

    with patch("services.vision_engine.socket.getaddrinfo", return_value=public_addr):
        with patch("services.vision_engine.httpx.Client", return_value=mock_client_ok_cm):
            result = fetch_image_bytes_for_indexing("https://cdn.example.com/start.png", None)
            assert result == png_bytes
            assert mock_client_ok.stream.call_count == 2

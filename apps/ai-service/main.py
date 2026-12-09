"""CraftSure AI Visual Discovery Inference Service Entrypoint.

Organized modular FastAPI application serving visual similarity inference.
"""

from contextlib import asynccontextmanager
import logging
import os
from typing import List
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes.health import router as health_router
from routes.crafts import router as crafts_router
from routes.predict import router as predict_router
from services.vision_engine import engine

logger = logging.getLogger("craftsure.ai")

_DEFAULT_DEV_CORS_ORIGINS: List[str] = [
    "http://localhost:4000",
    "http://127.0.0.1:4000",
]


def resolve_allowed_cors_origins() -> List[str]:
    """Parse AI_CORS_ORIGINS without wildcards; fail closed in production."""
    raw = os.environ.get("AI_CORS_ORIGINS", "")
    configured = [
        origin.strip()
        for origin in raw.split(",")
        if origin.strip() and origin.strip() != "*"
    ]
    if configured:
        return configured

    env_name = (
        os.environ.get("APP_ENV")
        or os.environ.get("ENVIRONMENT")
        or os.environ.get("NODE_ENV")
        or "development"
    ).strip().lower()
    if env_name == "production":
        return []
    return list(_DEFAULT_DEV_CORS_ORIGINS)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Warm up the CLIP + FAISS engine once on startup without crashing if weights are missing."""
    try:
        engine.ensure_loaded()
    except Exception as exc:
        logger.error("AI model warm-up failed during startup: %s", exc)
    yield


app = FastAPI(
    title="CraftSure AI Visual Discovery Inference Service",
    description="Probabilistic visual similarity and out-of-distribution craft identification.",
    version="0.4.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=resolve_allowed_cors_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Internal-API-Key"],
)

# Register domain routers
app.include_router(health_router)
app.include_router(crafts_router)
app.include_router(predict_router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

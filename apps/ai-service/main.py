"""CraftSure AI Visual Discovery Inference Service Entrypoint.

Organized modular FastAPI application serving visual similarity inference.
"""

from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes.health import router as health_router
from routes.crafts import router as crafts_router
from routes.predict import router as predict_router
from services.vision_engine import engine

logger = logging.getLogger("craftsure.ai")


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
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register domain routers
app.include_router(health_router)
app.include_router(crafts_router)
app.include_router(predict_router)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

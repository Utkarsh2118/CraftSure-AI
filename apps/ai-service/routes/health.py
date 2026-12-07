"""Health check route."""
from fastapi import APIRouter
from services.vision_engine import engine

router = APIRouter(tags=["Health"])


@router.get("/health")
def health_check():
    return {
        "status": "ok" if engine.is_loaded else "standby",
        "service": "craftsure-ai-inference",
        "version": "0.5.0",
        "modelLoaded": engine.is_loaded,
        "modelName": engine.model_identifier,
        "indexedCrafts": engine.indexed_craft_count,
        "indexedProducts": engine.indexed_product_count,
        "device": "cpu",
        "loadError": engine.load_error,
    }

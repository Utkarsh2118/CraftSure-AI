"""CraftSure AI Visual Discovery Matching Service.

Delegates visual matching to the genuine CLIP + FAISS vision_engine.
Strictly adheres to Rule 2: Visual similarity is not authenticity.
"""

from typing import Dict, Optional
import os
import sys

# Support running directly or as a package
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from models.schemas import (
    ProductSimilarityMatch,
    VisualSearchMatch,
    VisualSearchResponse,
)
from services.vision_engine import (
    CRAFT_KNOWLEDGE_BASE,
    InvalidImageError,
    ModelUnavailableError,
    engine,
)

# Preserve PILOT_CRAFTS export for /pilot-crafts route
PILOT_CRAFTS: Dict[str, Dict[str, object]] = {
    str(c["craftSlug"]): {
        "craftDefinitionId": c["craftDefinitionId"],
        "craftName": c["craftName"],
        "craftSlug": c["craftSlug"],
        "category": c["category"],
        "primaryDistrictName": c["primaryDistrictName"],
        "detectedTechniques": c["detectedTechniques"],
    }
    for c in CRAFT_KNOWLEDGE_BASE
}


def match_craft_image(
    image_bytes: Optional[bytes] = None,
    category_hint: Optional[str] = None,
    top_k: int = 3,
) -> VisualSearchResponse:
    """Runs genuine CLIP embedding + FAISS similarity search on the uploaded image."""
    if not image_bytes:
        raise InvalidImageError("An image file is required for visual search.")

    result = engine.predict(
        image_bytes=image_bytes,
        top_k=top_k,
        category_hint=category_hint,
    )

    top_matches = [VisualSearchMatch(**m) for m in result["topMatches"]]  # type: ignore[arg-type]
    product_scores = [
        ProductSimilarityMatch(**p) for p in result["matchedProductScores"]  # type: ignore[arg-type]
    ]

    return VisualSearchResponse(
        status=str(result["status"]),
        calibratedConfidence=float(result["calibratedConfidence"]),  # type: ignore[arg-type]
        topMatches=top_matches,
        matchedProducts=[],
        matchedProductScores=product_scores,
        modelName=engine.model_identifier,
        rejectionReason=result["rejectionReason"],  # type: ignore[arg-type]
    )


__all__ = [
    "PILOT_CRAFTS",
    "match_craft_image",
    "InvalidImageError",
    "ModelUnavailableError",
    "engine",
]

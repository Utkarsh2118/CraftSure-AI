"""Pydantic schemas for visual discovery and embedding endpoints."""
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class VisualSearchMatch(BaseModel):
    craftDefinitionId: str
    craftName: str
    craftSlug: str
    category: str
    primaryDistrictName: str
    detectedTechniques: List[str]
    visualSimilarityScore: float = Field(ge=0.0, le=1.0)
    rawCosineSimilarity: Optional[float] = None


class ProductSimilarityMatch(BaseModel):
    productId: str
    similarityScore: float = Field(ge=0.0, le=1.0)


class VisualSearchResponse(BaseModel):
    status: str = Field(description="'similarity_match' or 'unsupported_or_inconclusive'")
    calibratedConfidence: float = Field(ge=0.0, le=1.0)
    topMatches: List[VisualSearchMatch]
    matchedProducts: List[Dict[str, Any]] = Field(default_factory=list)
    matchedProductScores: List[ProductSimilarityMatch] = Field(default_factory=list)
    modelName: str = "ViT-B-32-quickgelu/openai"
    disclaimer: str = (
        "Visual similarity indicates stylistic match only. Authenticity requires artisan verification."
    )
    rejectionReason: Optional[str] = None


class ProductIndexItem(BaseModel):
    productId: str
    imageUrl: Optional[str] = None
    imageBase64: Optional[str] = None


class ProductIndexRequest(BaseModel):
    items: List[ProductIndexItem]


class ProductIndexResponse(BaseModel):
    indexedCount: int
    skippedCount: int
    totalIndexedProducts: int

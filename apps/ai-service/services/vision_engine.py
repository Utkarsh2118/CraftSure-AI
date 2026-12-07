"""Genuine CLIP + FAISS Visual Discovery & Craft Recognition Engine.

Runs on CPU (Render-friendly) using OpenCLIP ViT-B-32-quickgelu (512-d L2-normalized embeddings)
and FAISS IndexFlatIP for exact cosine similarity retrieval across craft prototypes and
marketplace product images.
"""

from __future__ import annotations

import base64
import io
import os
import threading
from typing import Dict, List, Optional, Tuple

import faiss
import httpx
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

# Avoid Xet CAS protocol issues on restricted networks when downloading HF weights
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

MAX_IMAGE_BYTES = 5 * 1024 * 1024
EMBEDDING_DIM = 512
MIN_CRAFT_COSINE_SIMILARITY = 0.21
MIN_CALIBRATED_CONFIDENCE = 0.35
SOFTMAX_TEMPERATURE = 0.05

CRAFT_KNOWLEDGE_BASE: List[Dict[str, object]] = [
    {
        "craftDefinitionId": "craft-lucknow-chikankari",
        "craftName": "Lucknow Chikankari",
        "craftSlug": "lucknow-chikankari",
        "category": "textiles_handloom",
        "primaryDistrictName": "Lucknow",
        "detectedTechniques": ["Shadow Work (Bakhiya)", "Murri", "Jaali (Openwork)"],
        "prompts": [
            "a photograph of Lucknow Chikankari white hand-embroidered cotton kurta with delicate shadow work and floral jaali stitches",
            "close-up of traditional Indian white-on-white chikan hand embroidery on mulmul fabric",
        ],
    },
    {
        "craftDefinitionId": "craft-banarasi-silk",
        "craftName": "Banarasi Silk & Brocade",
        "craftSlug": "banarasi-silk",
        "category": "textiles_handloom",
        "primaryDistrictName": "Varanasi",
        "detectedTechniques": ["Kadwa Weaving", "Kalga Brocade", "Zari Borders"],
        "prompts": [
            "a photograph of Banarasi silk saree with rich golden zari brocade and intricate woven floral motifs",
            "traditional Indian handloom Katan silk brocade textile with metallic gold pallu",
        ],
    },
    {
        "craftDefinitionId": "craft-moradabad-brassware",
        "craftName": "Moradabad Brassware",
        "craftSlug": "moradabad-brassware",
        "category": "metal_glass",
        "primaryDistrictName": "Moradabad",
        "detectedTechniques": ["Sand Casting", "Naqqaashi (Hand Chasing)", "Lacquering"],
        "prompts": [
            "a photograph of Moradabad hand-engraved brass urn vase with traditional floral naqqaashi carving",
            "traditional Indian handcrafted golden brass metalware pot with intricate chased patterns",
        ],
    },
    {
        "craftDefinitionId": "craft-gorakhpur-terracotta",
        "craftName": "Gorakhpur Terracotta",
        "craftSlug": "gorakhpur-terracotta",
        "category": "pottery_ceramics",
        "primaryDistrictName": "Gorakhpur",
        "detectedTechniques": ["Hand Modeling without Mold", "Clay Filigree Strips", "Wood Firing"],
        "prompts": [
            "a photograph of Gorakhpur terracotta clay elephant statue with ornate hand-applied clay filigree",
            "traditional Indian red-ochre earthenware terracotta horse or elephant sculpture",
        ],
    },
    {
        "craftDefinitionId": "craft-saharanpur-wood-carving",
        "craftName": "Saharanpur Wood Carving",
        "craftSlug": "saharanpur-wood-carving",
        "category": "woodwork",
        "primaryDistrictName": "Saharanpur",
        "detectedTechniques": ["Deep Floral Relief", "Lattice Jali", "Wax Polishing"],
        "prompts": [
            "a photograph of Saharanpur carved sheesham wood jali partition screen with floral relief",
            "traditional Indian dark hardwood furniture panel with intricate lattice wood carving",
        ],
    },
    {
        "craftDefinitionId": "craft-khurja-pottery",
        "craftName": "Khurja Pottery",
        "craftSlug": "khurja-pottery",
        "category": "pottery_ceramics",
        "primaryDistrictName": "Bulandshahr",
        "detectedTechniques": ["Wheel Throwing", "Hand-Painted Glaze", "Kiln Firing"],
        "prompts": [
            "a photograph of Khurja glazed ceramic pottery bowl or vase with hand-painted blue and green floral motifs",
            "colorful glazed stoneware ceramic tableware from Uttar Pradesh",
        ],
    },
    {
        "craftDefinitionId": "craft-firozabad-glassware",
        "craftName": "Firozabad Glassware",
        "craftSlug": "firozabad-glassware",
        "category": "metal_glass",
        "primaryDistrictName": "Firozabad",
        "detectedTechniques": ["Mouth Blowing", "Glass Bangle Shaping", "Zari & Stone Setting"],
        "prompts": [
            "a photograph of Firozabad colourful handcrafted glass bangles and blown glass craft",
            "traditional Indian decorative glass bangles with shimmer and gold detailing",
        ],
    },
    {
        "craftDefinitionId": "craft-bhadohi-carpets",
        "craftName": "Bhadohi Hand-Knotted Carpets",
        "craftSlug": "bhadohi-carpets",
        "category": "textiles_handloom",
        "primaryDistrictName": "Bhadohi",
        "detectedTechniques": ["Persian Knotting", "Wool & Silk Dyeing", "Hand Shearing"],
        "prompts": [
            "a photograph of Bhadohi hand-knotted wool carpet rug with traditional floral medallion pattern",
            "traditional Indian woven area rug with intricate symmetrical border",
        ],
    },
    {
        "craftDefinitionId": "craft-agra-marble-inlay",
        "craftName": "Agra Marble Inlay (Pietra Dura)",
        "craftSlug": "agra-marble-inlay",
        "category": "stone_inlay",
        "primaryDistrictName": "Agra",
        "detectedTechniques": ["Parchinkari Inlay", "Semi-Precious Stone Cutting", "Hand Polishing"],
        "prompts": [
            "a photograph of Agra white marble plate or box with pietra dura semi-precious stone floral inlay",
            "traditional Indian marble stone inlay handicraft with lapis and malachite patterns",
        ],
    },
    {
        "craftDefinitionId": "craft-zari-zardozi",
        "craftName": "Bareilly & Lucknow Zari-Zardozi",
        "craftSlug": "zari-zardozi",
        "category": "textiles_handloom",
        "primaryDistrictName": "Bareilly",
        "detectedTechniques": ["Dabka Metallic Embroidery", "Kora & Nakshi", "Adda Frame Work"],
        "prompts": [
            "a photograph of ornate golden zari zardozi metallic thread embroidery on velvet or silk fabric",
            "traditional Indian heavy metallic gold and silver dabka embroidery craft",
        ],
    },
    {
        "craftDefinitionId": "craft-azamgarh-black-pottery",
        "craftName": "Nizamabad Black Pottery",
        "craftSlug": "azamgarh-black-pottery",
        "category": "pottery_ceramics",
        "primaryDistrictName": "Azamgarh",
        "detectedTechniques": ["Smoke Firing", "Silver Powder Inlay", "Burnishing"],
        "prompts": [
            "a photograph of Nizamabad shiny black clay pottery vessel with fine silver geometric etching",
            "traditional Indian glossy black terracotta pot with silver inlay lines",
        ],
    },
    {
        "craftDefinitionId": "craft-kanpur-leather",
        "craftName": "Kanpur & Agra Leather Craft",
        "craftSlug": "kanpur-leather",
        "category": "leather_craft",
        "primaryDistrictName": "Kanpur Nagar",
        "detectedTechniques": ["Vegetable Tanning", "Hand Stitching", "Embossing"],
        "prompts": [
            "a photograph of handcrafted vegetable-tanned leather mojari shoes or stitched leather bag",
            "traditional Indian hand-tooled brown leather craft item",
        ],
    },
]

OOD_NEGATIVE_PROMPTS: List[str] = [
    "a photograph of a modern electronic circuit board, smartphone, laptop, or industrial machine",
    "a photograph of a plastic bottle, aluminum soda can, or car engine part",
    "a digital screenshot of plain text, spreadsheet, or computer code",
    "a solid blank white or black image with no object",
]


class ModelUnavailableError(RuntimeError):
    """Raised when CLIP weights or inference runtime cannot be initialized."""


class InvalidImageError(ValueError):
    """Raised when uploaded bytes are empty, oversized, or not a valid image."""


class ClipFaissEngine:
    """Thread-safe CLIP + FAISS inference and retrieval engine."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._model = None
        self._preprocess = None
        self._tokenizer = None
        self._torch = None
        self._model_name = "ViT-B-32-quickgelu"
        self._pretrained = "openai"
        self._load_error: Optional[str] = None
        self._craft_index: Optional[faiss.IndexFlatIP] = None
        self._ood_embeddings: Optional[np.ndarray] = None
        self._product_index: Optional[faiss.IndexFlatIP] = None
        self._product_ids: List[str] = []

    @property
    def is_loaded(self) -> bool:
        return self._model is not None and self._craft_index is not None

    @property
    def load_error(self) -> Optional[str]:
        return self._load_error

    @property
    def model_identifier(self) -> str:
        return f"{self._model_name}/{self._pretrained}"

    @property
    def indexed_craft_count(self) -> int:
        return len(CRAFT_KNOWLEDGE_BASE) if self._craft_index is not None else 0

    @property
    def indexed_product_count(self) -> int:
        return len(self._product_ids)

    def ensure_loaded(self) -> None:
        if self.is_loaded:
            return
        with self._lock:
            if self.is_loaded:
                return
            try:
                import open_clip
                import torch

                model, _, preprocess = open_clip.create_model_and_transforms(
                    self._model_name,
                    pretrained=self._pretrained,
                    device="cpu",
                )
                model.eval()
                tokenizer = open_clip.get_tokenizer(self._model_name)

                self._torch = torch
                self._model = model
                self._preprocess = preprocess
                self._tokenizer = tokenizer
                self._build_craft_and_ood_indices()
                self._load_error = None
            except Exception as exc:
                self._load_error = str(exc)
                self._model = None
                self._craft_index = None
                raise ModelUnavailableError(
                    f"AI model weights ({self.model_identifier}) are unavailable: {exc}"
                ) from exc

    def _encode_texts(self, texts: List[str]) -> np.ndarray:
        assert self._torch is not None and self._model is not None and self._tokenizer is not None
        tokens = self._tokenizer(texts)
        with self._torch.inference_mode():
            feats = self._model.encode_text(tokens)
            feats = feats / feats.norm(dim=-1, keepdim=True)
        return feats.cpu().numpy().astype("float32")

    def _build_craft_and_ood_indices(self) -> None:
        craft_vectors: List[np.ndarray] = []
        for craft in CRAFT_KNOWLEDGE_BASE:
            prompts = craft["prompts"]
            assert isinstance(prompts, list)
            prompt_vecs = self._encode_texts([str(p) for p in prompts])
            mean_vec = prompt_vecs.mean(axis=0)
            norm = float(np.linalg.norm(mean_vec))
            if norm > 0:
                mean_vec = mean_vec / norm
            craft_vectors.append(mean_vec.astype("float32"))

        craft_matrix = np.vstack(craft_vectors).astype("float32")
        index = faiss.IndexFlatIP(EMBEDDING_DIM)
        index.add(craft_matrix)
        self._craft_index = index
        self._ood_embeddings = self._encode_texts(OOD_NEGATIVE_PROMPTS)

    def preprocess_and_embed_image(self, image_bytes: bytes) -> np.ndarray:
        if not image_bytes:
            raise InvalidImageError("Uploaded image is empty.")
        if len(image_bytes) > MAX_IMAGE_BYTES:
            raise InvalidImageError("Uploaded image exceeds the 5 MB limit.")

        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                img.verify()
            with Image.open(io.BytesIO(image_bytes)) as img:
                rgb = ImageOps.exif_transpose(img).convert("RGB")
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise InvalidImageError(f"Invalid or corrupted image file: {exc}") from exc

        self.ensure_loaded()
        assert self._torch is not None and self._model is not None and self._preprocess is not None

        tensor = self._preprocess(rgb).unsqueeze(0)
        with self._torch.inference_mode():
            feats = self._model.encode_image(tensor)
            feats = feats / feats.norm(dim=-1, keepdim=True)
        return feats.cpu().numpy().astype("float32")

    def index_products(self, items: List[Tuple[str, bytes]]) -> Tuple[int, int]:
        """Embeds product images and builds/replaces the FAISS product similarity index."""
        self.ensure_loaded()
        vectors: List[np.ndarray] = []
        ids: List[str] = []
        skipped = 0

        for product_id, img_bytes in items:
            try:
                vec = self.preprocess_and_embed_image(img_bytes)
                vectors.append(vec[0])
                ids.append(product_id)
            except InvalidImageError:
                skipped += 1

        with self._lock:
            if vectors:
                matrix = np.vstack(vectors).astype("float32")
                prod_index = faiss.IndexFlatIP(EMBEDDING_DIM)
                prod_index.add(matrix)
                self._product_index = prod_index
                self._product_ids = ids
            else:
                self._product_index = None
                self._product_ids = []

        return len(ids), skipped

    def predict(
        self,
        image_bytes: bytes,
        top_k: int = 3,
        category_hint: Optional[str] = None,
    ) -> Dict[str, object]:
        query_vec = self.preprocess_and_embed_image(image_bytes)
        assert self._craft_index is not None and self._ood_embeddings is not None

        k = min(max(1, top_k), len(CRAFT_KNOWLEDGE_BASE))
        scores, indices = self._craft_index.search(query_vec, len(CRAFT_KNOWLEDGE_BASE))
        craft_scores_all = scores[0]
        craft_indices_all = indices[0]

        ood_sims = (query_vec @ self._ood_embeddings.T)[0]
        max_ood_sim = float(np.max(ood_sims))

        # Optional soft prior boost only when caller explicitly supplies a valid craft category
        adjusted_logits: List[float] = []
        raw_sims: List[float] = []
        ordered_crafts: List[Dict[str, object]] = []

        for raw_sim, idx in zip(craft_scores_all, craft_indices_all):
            craft = CRAFT_KNOWLEDGE_BASE[int(idx)]
            sim_val = float(raw_sim)
            bonus = 0.015 if category_hint and craft["category"] == category_hint else 0.0
            raw_sims.append(sim_val)
            adjusted_logits.append((sim_val + bonus) / SOFTMAX_TEMPERATURE)
            ordered_crafts.append(craft)

        ood_logits = [float(s) / SOFTMAX_TEMPERATURE for s in ood_sims]
        all_logits = np.array(adjusted_logits + ood_logits, dtype="float64")
        all_logits = all_logits - np.max(all_logits)
        probs = np.exp(all_logits)
        probs = probs / np.sum(probs)

        craft_probs = probs[: len(CRAFT_KNOWLEDGE_BASE)]
        top_raw_sim = raw_sims[0]
        top_calibrated_conf = float(np.clip(craft_probs[0], 0.0, 1.0))

        # Honest Out-of-Distribution / inconclusive gate
        if (
            top_raw_sim < MIN_CRAFT_COSINE_SIMILARITY
            or max_ood_sim >= top_raw_sim
            or top_calibrated_conf < MIN_CALIBRATED_CONFIDENCE
        ):
            return {
                "status": "unsupported_or_inconclusive",
                "calibratedConfidence": round(top_calibrated_conf, 4),
                "topMatches": [],
                "matchedProductScores": [],
                "rejectionReason": "out_of_distribution",
            }

        top_matches = []
        for rank in range(k):
            craft = ordered_crafts[rank]
            prob = float(np.clip(craft_probs[rank], 0.0, 1.0))
            if rank > 0 and prob < 0.05:
                continue
            top_matches.append(
                {
                    "craftDefinitionId": craft["craftDefinitionId"],
                    "craftName": craft["craftName"],
                    "craftSlug": craft["craftSlug"],
                    "category": craft["category"],
                    "primaryDistrictName": craft["primaryDistrictName"],
                    "detectedTechniques": craft["detectedTechniques"],
                    "visualSimilarityScore": round(prob, 4),
                    "rawCosineSimilarity": round(raw_sims[rank], 4),
                }
            )

        matched_products: List[Dict[str, object]] = []
        with self._lock:
            if self._product_index is not None and self._product_ids:
                pk = min(6, len(self._product_ids))
                p_scores, p_indices = self._product_index.search(query_vec, pk)
                for p_sim, p_idx in zip(p_scores[0], p_indices[0]):
                    if int(p_idx) < 0:
                        continue
                    sim_float = float(p_sim)
                    if sim_float >= 0.22:
                        matched_products.append(
                            {
                                "productId": self._product_ids[int(p_idx)],
                                "similarityScore": round(max(0.0, min(1.0, sim_float)), 4),
                            }
                        )

        return {
            "status": "similarity_match",
            "calibratedConfidence": round(top_calibrated_conf, 4),
            "topMatches": top_matches,
            "matchedProductScores": matched_products,
            "rejectionReason": None,
        }


def fetch_image_bytes_for_indexing(
    image_url: Optional[str],
    image_base64: Optional[str],
) -> Optional[bytes]:
    if image_base64:
        raw = image_base64.split(",", 1)[-1]
        try:
            return base64.b64decode(raw, validate=True)
        except Exception:
            return None
    if image_url and (image_url.startswith("https://") or image_url.startswith("http://")):
        try:
            with httpx.Client(timeout=8.0, follow_redirects=True) as client:
                resp = client.get(image_url)
                if resp.status_code == 200 and len(resp.content) <= MAX_IMAGE_BYTES:
                    return resp.content
        except Exception:
            return None
    return None


engine = ClipFaissEngine()

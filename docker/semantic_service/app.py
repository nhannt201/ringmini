from typing import List, Optional
from fastapi import FastAPI, Request
from pydantic import BaseModel
import numpy as np
import time
import logging

from sentence_transformers import SentenceTransformer
from numpy.linalg import norm

logging.basicConfig(level=logging.INFO, format='[semantic-service] %(levelname)s: %(message)s')
logger = logging.getLogger('semantic_service')

app = FastAPI(title="Semantic Filter Service (SentenceTransformers all-MiniLM-L12-v2)")

# load model once at startup
MODEL_NAME = 'sentence-transformers/all-MiniLM-L12-v2'
try:
    model = SentenceTransformer(MODEL_NAME)
    logger.info(f'Loaded sentence-transformers model: {MODEL_NAME}')
except Exception as e:
    logger.exception('failed to load sentence-transformers model')
    model = None


class EmbedRequest(BaseModel):
    texts: List[str]


class EmbedResponse(BaseModel):
    embeddings: List[List[float]]


@app.get('/health')
def health():
    return {'ok': True, 'mode': 'sentence-transformers', 'model': MODEL_NAME, 'note': 'all-MiniLM-L12-v2 embeddings (CPU)'}


# Note: filter endpoint removed. This service now only exposes `/embed` for embeddings.


@app.post('/embed', response_model=EmbedResponse)
def embed_texts(req: EmbedRequest):
    """Return embeddings (list of vectors) for provided texts using the loaded model.

    This endpoint accepts a JSON body { "texts": ["a","b",...] } and returns
    { "embeddings": [[...], [...], ...] } where each vector is a float list.
    """
    if not req.texts:
        return EmbedResponse(embeddings=[])
    if model is None:
        return EmbedResponse(embeddings=[[] for _ in req.texts])
    try:
        mats = model.encode(req.texts, convert_to_numpy=True, show_progress_bar=False)
        # ensure conversion to Python lists of floats
        out = [list(map(float, row)) for row in mats]
        return EmbedResponse(embeddings=out)
    except Exception as e:
        logger.exception('embed error')
        return EmbedResponse(embeddings=[[] for _ in req.texts])


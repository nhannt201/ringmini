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

app = FastAPI(title="Semantic Filter Service (SentenceTransformers all-MiniLM-L6-v2)")

# load model once at startup
MODEL_NAME = 'sentence-transformers/all-MiniLM-L6-v2'
try:
    model = SentenceTransformer(MODEL_NAME)
    logger.info(f'Loaded sentence-transformers model: {MODEL_NAME}')
except Exception as e:
    logger.exception('failed to load sentence-transformers model')
    model = None


class FilterRequest(BaseModel):
    user_question: str
    snippets: List[str]
    threshold: Optional[float] = 0.72


class FilterResponse(BaseModel):
    similarities: List[float]
    matches: List[bool]
    related_snippets: List[str]
    any_match: bool
    diagnostics: Optional[dict] = None


def cosine_sim(a: np.ndarray, b: np.ndarray) -> float:
    denom = (np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0:
        return 0.0
    return float(np.dot(a, b) / denom)


@app.get('/health')
def health():
    return {'ok': True, 'mode': 'sentence-transformers', 'model': MODEL_NAME, 'note': 'all-MiniLM-L6-v2 embeddings (CPU)'}


@app.post('/filter', response_model=FilterResponse)
def filter_snippets(req: FilterRequest, request: Request):
    if not req.snippets:
        return FilterResponse(similarities=[], matches=[], related_snippets=[], any_match=False)

    start = time.time()
    try:
        if model is None:
            raise RuntimeError('embedding model not loaded')

        texts = [req.user_question] + req.snippets
        # compute embeddings (batch internally)
        mats = model.encode(texts, convert_to_numpy=True, show_progress_bar=False)
        q_vec = mats[0]
        s_vecs = mats[1:]

        sims: List[float] = []
        matches: List[bool] = []
        related: List[str] = []
        for i, sv in enumerate(s_vecs):
            denom = (norm(q_vec) * norm(sv))
            sim = 0.0 if denom == 0 else float(np.dot(q_vec, sv) / denom)
            sims.append(sim)
            ok = sim >= float(req.threshold or 0.72)
            matches.append(ok)
            if ok:
                related.append(req.snippets[i])

        duration_ms = int((time.time() - start) * 1000)
        # build diagnostics payload to return in response (backend may persist this)
        diagnostics = None
        try:
            sample_sims = sims[:10]
            sample_matches = matches[:10]
            matches_count = sum(1 for m in sample_matches if m)
            detailed = []
            for i in range(min(len(req.snippets), 10)):
                excerpt = (req.snippets[i] or '')[:200].replace('\n', ' ')
                detailed.append({'index': i, 'excerpt': excerpt, 'score': round(float(sims[i]), 6), 'match': bool(matches[i])})

            # sort detailed list by score desc so consumers receive highest-match first
            detailed = sorted(detailed, key=lambda x: x.get('score', 0), reverse=True)

            diagnostics = {
                'path': str(request.url.path),
                'question_excerpt': (req.user_question or '')[:120],
                'snippets_count': len(req.snippets),
                'threshold': req.threshold,
                'duration_ms': duration_ms,
                'sample_sims': sample_sims,
                'sample_matches': sample_matches,
                'matches_count': matches_count,
                'detailed': detailed
            }
            # keep a lightweight log locally at INFO level
            logger.debug('filter diagnostics prepared')
        except Exception:
            diagnostics = { 'path': str(request.url.path), 'snippets_count': len(req.snippets), 'duration_ms': duration_ms }

        return FilterResponse(similarities=sims, matches=matches, related_snippets=related, any_match=any(matches), diagnostics=diagnostics)
    except Exception as e:
        duration_ms = int((time.time() - start) * 1000)
        try:
            logger.exception('tfidf error', exc_info=e)
        except Exception:
            pass
        sims = [0.0 for _ in req.snippets]
        matches = [False for _ in req.snippets]
        diagnostics = { 'path': str(request.url.path), 'error': str(e), 'duration_ms': duration_ms }
        return FilterResponse(similarities=sims, matches=matches, related_snippets=[], any_match=False, diagnostics=diagnostics)


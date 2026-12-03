"""LoanScope ML service (FastAPI).

Endpoints (PRD §13):
  GET  /health          liveness, no auth (used by the web app's cold-start check)
  GET  /model-info      versions in use
  POST /extract-report  read, verify and analyse a credit report
  POST /predict         approval, default risk, safe amount, rate + SHAP and counterfactuals
/early-warning is added in Milestone 8.

Only the Next.js server calls this service, with the X-ML-Secret header.
"""

import logging
import threading
from contextlib import asynccontextmanager
from urllib.parse import urlparse

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, status
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.extraction.pipeline import PARSER_VERSION, run_pipeline
from app.llm.provider import get_provider
from app.models.predict import PredictRequest, PredictResponse, predict, warm_up
from app.models.registry import ModelsUnavailable, get_models
from app.schemas import ExtractionResult, ExtractRequest
from app.security import require_secret

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("loanscope.ml")


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Warm the models in the background so /health answers at once on a cold
    # Hugging Face start, while the first /predict is still fast.
    def _warm() -> None:
        try:
            warm_up()
            log.info("models_ready")
        except ModelsUnavailable:
            log.warning("models_missing: run python -m training.train")

    threading.Thread(target=_warm, daemon=True).start()
    yield


app = FastAPI(title="LoanScope ML service", version="0.1.0", docs_url=None, redoc_url=None, lifespan=lifespan)

PDF_MAGIC = b"%PDF-"
JPEG_MAGIC = b"\xff\xd8\xff"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/model-info", dependencies=[Depends(require_secret)])
def model_info(settings: Settings = Depends(get_settings)) -> dict:
    return {
        "parser_version": PARSER_VERSION,
        "llm_provider": settings.llm_provider if settings.llm_api_key else None,
        "llm_model": settings.llm_model if settings.llm_api_key else None,
        "models": _models_info(),
    }


def _models_info() -> dict:
    try:
        m = get_models()
    except ModelsUnavailable:
        return {}
    return {
        "version": m.version,
        "families": m.metadata.get("families"),
        "trained_at": m.metadata.get("trained_at"),
        "data_source": m.metadata.get("data_source"),
    }


@app.post("/predict", dependencies=[Depends(require_secret)], response_model=PredictResponse)
def predict_endpoint(req: PredictRequest) -> PredictResponse:
    """Approval, default risk, safe amount, rate, SHAP and counterfactuals (PRD §7)."""
    try:
        result = predict(req)
    except ModelsUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "models are not available") from exc
    log.info("predict products=%d latency_ms=%d", len(req.products), result.latency_ms)
    return result


def sniff_matches(data: bytes, mime_type: str) -> bool:
    """Check the file's real signature, not just its declared type (PRD §18)."""
    if mime_type == "application/pdf":
        return data[:1024].lstrip().startswith(PDF_MAGIC)
    if mime_type == "image/jpeg":
        return data.startswith(JPEG_MAGIC)
    if mime_type == "image/png":
        return data.startswith(PNG_MAGIC)
    return False


def download(url: str, settings: Settings) -> bytes:
    host = (urlparse(url).hostname or "").lower()
    allowed = settings.allowed_hosts
    if host not in allowed and not any(host.endswith(f".{h}") for h in allowed):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "file host not allowed")
    with httpx.Client(timeout=20.0, follow_redirects=False) as client, client.stream("GET", url) as resp:
        if resp.status_code != 200:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"could not fetch file ({resp.status_code})")
        chunks, size = [], 0
        for chunk in resp.iter_bytes():
            size += len(chunk)
            if size > settings.max_file_bytes:
                raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "file too large")
            chunks.append(chunk)
    return b"".join(chunks)


def process(req: ExtractRequest, settings: Settings) -> ExtractionResult:
    data = download(str(req.file_url), settings)
    if not sniff_matches(data, req.mime_type):
        return run_pipeline(
            b"",
            report_id=req.report_id,
            mime_type=req.mime_type,
            password=None,
            profile=req.profile,
            settings=settings,
            llm=None,
        )
    result = run_pipeline(
        data,
        report_id=req.report_id,
        mime_type=req.mime_type,
        password=req.password,
        profile=req.profile,
        settings=settings,
        llm=get_provider(),
    )
    # Log outcome only — never names, PAN, phone or report contents.
    log.info(
        "report_processed report_id=%s status=%s bureau=%s confidence=%.2f flags=%s",
        req.report_id,
        result.status,
        result.bureau,
        result.confidence,
        [f.code for f in result.flags],
    )
    return result


def process_and_callback(req: ExtractRequest, settings: Settings) -> None:
    try:
        result = process(req, settings)
    except HTTPException as exc:
        result = ExtractionResult(
            report_id=req.report_id,
            status="rejected",
            parser_version=PARSER_VERSION,
            error="fetch_failed" if exc.status_code != 413 else "file_too_large",
        )
    except Exception:  # never leave the web app waiting forever
        log.exception("report_failed report_id=%s", req.report_id)
        result = ExtractionResult(
            report_id=req.report_id, status="rejected", parser_version=PARSER_VERSION, error="internal_error"
        )
    try:
        with httpx.Client(timeout=20.0) as client:
            client.post(
                str(req.callback_url),
                content=result.model_dump_json(),
                headers={"content-type": "application/json", "x-ml-secret": settings.ml_service_secret},
            ).raise_for_status()
    except httpx.HTTPError:
        log.exception("callback_failed report_id=%s", req.report_id)


@app.post("/extract-report", dependencies=[Depends(require_secret)], response_model=ExtractionResult)
def extract_report(req: ExtractRequest, background: BackgroundTasks, settings: Settings = Depends(get_settings)):
    """Synchronous by default. With callback_url: answer 202 now, POST the result when done."""
    if req.callback_url is not None:
        cb_host = (req.callback_url.host or "").lower()
        if cb_host not in settings.allowed_hosts and not any(cb_host.endswith(f".{h}") for h in settings.allowed_hosts):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "callback host not allowed")
        background.add_task(process_and_callback, req, settings)
        return JSONResponse({"report_id": req.report_id, "status": "processing"}, status_code=202)
    return process(req, settings)

# LoanScope ML service — Hugging Face Spaces (Docker SDK).
# HF Spaces runs the container as user 1000 and routes traffic to port 7860.
FROM python:3.11-slim

# Tesseract for reports that are scanned images (PRD §5.2).
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 1000 app
WORKDIR /home/app/service

COPY --chown=app:app requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=app:app app ./app
# Trained models ship inside the image (PRD §19); models/CURRENT names the version.
COPY --chown=app:app models ./models

USER app
ENV PYTHONUNBUFFERED=1 PORT=7860
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7860/health')"
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers"]

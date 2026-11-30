# Cloud worker image: Node + ffmpeg + Python tools. Runs the one-shot worker by default.
#
#   docker build -t reel-worker .
#   docker run --rm --env-file .env reel-worker                      # drains the queue once
#   docker run --rm --env-file .env -e WORKER_JOB_TYPES=noop reel-worker
#
# Add Whisper (about 1 GB larger, the model downloads on first use):
#   docker build --build-arg WITH_WHISPER=1 -t reel-worker .
#
# The GitHub Actions workflow does NOT use this image (installing on the runner starts faster than
# building an image every run). It is for an always-on container (Render, Fly, Railway) and for local parity.
FROM node:22-bookworm-slim

ARG WITH_WHISPER=0

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv fonts-liberation fontconfig ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Python tools first: they change less often than the app code, so this layer caches well.
COPY pipeline/requirements.txt pipeline/requirements.txt
COPY pipeline/requirements-asr.txt pipeline/requirements-asr.txt
RUN python3 -m venv pipeline/.venv \
 && pipeline/.venv/bin/pip install --no-cache-dir -r pipeline/requirements.txt \
 && if [ "$WITH_WHISPER" = "1" ]; then \
      python3 -m venv pipeline/.venv-asr \
      && pipeline/.venv-asr/bin/pip install --no-cache-dir -r pipeline/requirements-asr.txt; \
    fi

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Linux has no Helvetica Neue; Liberation Sans is installed above and is the caption font here.
ENV CAPTION_FONT="Liberation Sans" \
    DATA_DIR=/data \
    NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]

# No DATABASE_URL or other secret is baked in: pass them at run time.
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["npm", "run", "worker:once", "--", "--max-jobs", "5", "--max-minutes", "30"]

# The app as one process, on any host that runs a container (see docs/DEPLOY.md).
# Nothing secret goes into the image: the host's settings give LLM_API_URL, LLM_API_KEY and the rest when it starts.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 VOICE_LEDGER_PATH=/data/voice-ledger.json
RUN useradd --uid 10001 --no-create-home app && mkdir /data && chown app /data

WORKDIR /srv
COPY requirements.txt requirements.txt
# --require-hashes: every library, each dependency too, must be listed in requirements.txt with the hashes of its files, or the build stops.
RUN pip install --no-cache-dir --require-hashes -r requirements.txt

# Named folders only (never the whole folder), and only what the app reads at run time. The 37 MB of downloaded
# originals in corpus/raw and every test file (see .dockerignore) stay out.
COPY app app
COPY contract contract
COPY decode decode
COPY engine engine
COPY extras extras
COPY intake intake
COPY qa qa
COPY static static
COPY corpus/passages.json corpus/passages.json
COPY corpus/checked-by-hand.json corpus/checked-by-hand.json

USER app

# One process: the allowances are counted in memory, so a second worker or instance would count on its own. The host sets
# PORT. No access log: it would record each visitor's address and the page asked for.
CMD ["sh", "-c", "exec uvicorn --factory app.serve:build --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]

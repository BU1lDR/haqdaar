"""The browser side of voice input.

The Node tests under web_tests/ run from here, so one pytest command covers everything. The WAV bytes the browser
module writes are checked by the server's own parser and by the real route, so the two sides cannot drift apart.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import extras.voice as voice
from extras.voice.audio import Wav, parse_wav
from extras.voice.transcribe import FakeTranscriber

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
STATIC = ROOT / "static" / "extras" / "voice"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="node is not installed, so the browser-side tests did not run")


def node(*args):
    return subprocess.run([NODE, *args], cwd=ROOT, capture_output=True, timeout=120)


def browser_wav(seconds, rate=16000):
    """WAV bytes written by static/extras/voice/wav.js for a 440 Hz tone."""
    script = f"""
import {{ encodeWav }} from {json.dumps((STATIC / "wav.js").as_uri())};
const rate = {rate};
const samples = new Float32Array(Math.round({seconds} * rate)).map((_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / rate));
process.stdout.write(encodeWav(samples, rate));
"""
    run = node("--input-type=module", "-e", script)
    assert run.returncode == 0 and run.stderr == b"", run.stderr.decode()
    return run.stdout


@needs_node
def test_the_node_tests_pass():
    # a test that waits for something that never comes fails after 4 s instead of stalling the run
    run = node("--test", "--test-force-exit", "--test-timeout=4000", "extras/voice/web_tests/*.test.mjs")
    out = run.stdout.decode() + run.stderr.decode()
    assert run.returncode == 0, out
    assert int(re.search(r"tests (\d+)", out).group(1)) > 0, "the Node runner found no tests"


@needs_node
@pytest.mark.parametrize("seconds, frames", [(1.5, 24000), (60, 960000), (61, 960000)])
def test_what_the_browser_module_writes_passes_the_server_check(seconds, frames):
    assert parse_wav(browser_wav(seconds)) == Wav(16000, frames)


@needs_node
def test_the_real_route_accepts_what_the_browser_module_writes(tmp_path):
    env = {"FEATURE_VOICE": "1", "VOICE_LEDGER_PATH": str(tmp_path / "ledger.json")}
    app = FastAPI()
    app.include_router(voice.build(env, FakeTranscriber("namaste")))
    with TestClient(app) as client:
        response = client.post("/api/voice/transcribe?lang=hi", content=browser_wav(2), headers={"X-Consent": "1", "Content-Type": "audio/wav"})
    assert response.status_code == 200
    assert response.json() == {"transcript": "namaste", "seconds": 2.0, "lang": "hi"}

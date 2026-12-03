"""The entry point: `uvicorn --factory app.serve:build`.

It is the only place that reads .env, and it does so before the app is built: the feature flags are read when the app is built,
and the voice extra reads its settings the first time it is imported. Importing this module changes nothing.

The model clients are built from LLM_API_URL, LLM_API_KEY and LLM_MODEL. With those unset the model is off and the app runs
on its rules alone.
"""
import os
from pathlib import Path

from app import llm, readcheck, watch
from app.env import load_env
from app.main import create_app

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def build():
    load_env(ENV_FILE)
    return create_app(**llm.from_env(os.environ), watch=watch.from_env(os.environ), checks=readcheck.from_env(os.environ))

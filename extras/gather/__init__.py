"""The gathering list (row 7). Behind the flag FEATURE_GATHER, which the host reads to decide whether to load the list's files.

The list needs no route of its own: it works out the documents to gather from the result the host page already holds, so
nothing is sent anywhere and nothing is read from disk. `router` is therefore empty and mounting it adds nothing. The list's
files are in static/extras/gather/ (gather-list.js and .css, with gather.js and strings.js beside them).
"""
from fastapi import APIRouter

FLAG = "FEATURE_GATHER"
router = APIRouter()

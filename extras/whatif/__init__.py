"""The what-if panel (row 8). Behind the flag FEATURE_WHATIF, which the host reads to decide whether to load the panel's files.

The panel needs no route of its own: it hands the changed case to the host page, which routes it with the contract's own
POST /api/route and gives the answer back. So `router` is empty and mounting it adds nothing. The panel's files are in
static/extras/whatif/ (what-if-panel.js and .css, with controller.js, diff.js and strings.js beside them).
"""
from fastapi import APIRouter

FLAG = "FEATURE_WHATIF"
router = APIRouter()

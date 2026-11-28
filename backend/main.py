"""FastAPI app.  Run from the repo root:  uvicorn backend.main:app --reload
Interactive API docs: http://127.0.0.1:8000/docs
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.api.routes import router
from backend.config import get_settings
from scraper.paths import ROOT

app = FastAPI(
    title="Saki API",
    description="MLBB draft suggestions. Counter data: mlbbhub.com. Pro matches: Liquipedia (CC-BY-SA 3.0).",
    version="0.1.0",
)

# CORS: browsers block a page on one origin (e.g. the React dev server on :5173) from
# calling an API on another (:8000) unless the API lists that origin as allowed.
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(get_settings().allowed_origins),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

app.include_router(router, prefix="/api")

# The built React site (frontend/dist, from `npm run build`) is served by the same app, so the
# whole site is one URL. app.frontend() routes are low priority: /api routes always win.
# On Vercel these files are moved to the CDN at build time.
FRONTEND_DIST = ROOT / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    app.frontend("/", directory=FRONTEND_DIST)

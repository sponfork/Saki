"""Vercel entrypoint: Vercel looks for a FastAPI `app` in app.py at the repo root.
Locally you can run either `uvicorn app:app` or `uvicorn backend.main:app`."""
from backend.main import app  # noqa: F401

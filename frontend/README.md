# Saki frontend

React + Vite + TypeScript draft board. See the repo's `CLAUDE.md` for the full picture.

```bash
npm install
npm run dev      # needs the backend on :8000 (uvicorn backend.main:app --reload); /api is proxied
npm test         # vitest: draft/lane/evidence logic
npm run build    # outputs dist/, which FastAPI serves at /
```

Hero portraits: `python -m scraper.portraits` (from the repo root) downloads `<slug>.jpg` files into `public/portraits/`; missing ones fall back to initials.

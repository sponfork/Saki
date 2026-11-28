# Saki frontend

React + Vite + TypeScript draft board. See the repo's `CLAUDE.md` for the full picture.

```bash
npm install
npm run dev      # needs the backend on :8000 (uvicorn backend.main:app --reload); /api is proxied
npm test         # vitest: draft/lane/evidence logic
npm run build    # outputs dist/, which FastAPI serves at /
```

Hero portraits: put `<slug>.webp` files in `public/portraits/`; missing ones fall back to initials.

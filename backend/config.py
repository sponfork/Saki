"""Settings, read from environment variables (and the repo's .env file in development)."""
import os
from dataclasses import dataclass
from functools import lru_cache

from dotenv import load_dotenv

from scraper.paths import ROOT


@dataclass(frozen=True)
class Settings:
    groq_api_key: str | None
    groq_model: str
    allowed_origins: tuple[str, ...]  # websites allowed to call the API from a browser (CORS)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    # Explicit path: load_dotenv() without one guesses from the call stack and can fail.
    # Real environment variables win over .env (override=False), which is what hosts use.
    load_dotenv(ROOT / ".env", override=False)
    origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173")
    return Settings(
        groq_api_key=os.getenv("GROQ_API_KEY") or None,
        groq_model=os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b"),
        allowed_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
    )

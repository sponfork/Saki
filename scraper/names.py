"""Hero name handling.

The same hero is spelled differently across sources: "X.Borg" (display),
"x-borg" (mlbbhub URL slug), "xborg" (Liquipedia). Everything in Saki is keyed
by the mlbbhub-style slug, and all matching goes through normalize_name().
"""
import re


def normalize_name(name: str) -> str:
    """Reduce a hero name to a comparison key: lowercase letters and digits only.

    >>> normalize_name("X.Borg") == normalize_name("x-borg") == "xborg"
    True
    """
    return re.sub(r"[^a-z0-9]", "", name.lower())


def slugify(name: str) -> str:
    """Build an mlbbhub-style slug from a display name.

    Only used for heroes that have no page of their own (pages give us the real slug).
    "Popol and Kupa" -> "popol-and-kupa", "Chang'e" -> "change", "X.Borg" -> "x-borg".
    """
    s = name.lower().replace("'", "")
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")

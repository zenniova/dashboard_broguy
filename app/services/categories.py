import json
from functools import lru_cache
from pathlib import Path

DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "sku_categories.json"


@lru_cache(maxsize=1)
def load_sku_categories() -> dict:
    if not DATA_FILE.exists():
        return {"categories": [], "sku_to_category": {}}
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def get_sku_category(master_sku: str) -> str | None:
    mapping = load_sku_categories().get("sku_to_category") or {}
    return mapping.get(master_sku)


def list_categories() -> list[str]:
    return list(load_sku_categories().get("categories") or [])

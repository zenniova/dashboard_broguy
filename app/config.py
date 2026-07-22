import os
from pathlib import Path

# Vercel sets VERCEL=1 automatically
IS_VERCEL = os.getenv("VERCEL", "").lower() in ("1", "true")

_default_upload_only = "true" if IS_VERCEL else "false"
UPLOAD_ONLY = os.getenv("UPLOAD_ONLY", _default_upload_only).lower() in ("true", "1", "yes")

_default_data = "/tmp/broguy_data" if IS_VERCEL else "data"
DATA_PATH = Path(os.getenv("DATA_PATH", _default_data)).resolve()

PORT = int(os.getenv("PORT", "8000"))

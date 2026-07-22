import os
from pathlib import Path

UPLOAD_ONLY = os.getenv("UPLOAD_ONLY", "false").lower() in ("true", "1", "yes")
DATA_PATH = Path(os.getenv("DATA_PATH", "data")).resolve()
PORT = int(os.getenv("PORT", "8000"))

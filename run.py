import os

import uvicorn

from app.config import PORT, UPLOAD_ONLY

if __name__ == "__main__":
    reload = os.getenv("ENV", "development") == "development" and not UPLOAD_ONLY
    uvicorn.run("app.main:app", host="0.0.0.0", port=PORT, reload=reload)

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from app.config import DATA_PATH, UPLOAD_ONLY

DATA_DIR = DATA_PATH
INCOMING_DIR = DATA_DIR / "incoming"
PROCESSED_DIR = DATA_DIR / "processed"
DB_PATH = DATA_DIR / "broguy.db"

DATABASE_URL = f"sqlite:///{DB_PATH}"

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_dirs():
    paths = [DATA_DIR, PROCESSED_DIR]
    if not UPLOAD_ONLY:
        paths.extend([INCOMING_DIR / "stock", INCOMING_DIR / "sales"])
    for path in paths:
        path.mkdir(parents=True, exist_ok=True)

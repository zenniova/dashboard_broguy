"""Reset database and import sample CSV files."""
from pathlib import Path

from app.database import INCOMING_DIR, SessionLocal, engine, init_dirs
from app.models import Base
from app.services.importer import import_file

BASE_DIR = Path(__file__).resolve().parent

init_dirs()
Base.metadata.drop_all(bind=engine)
Base.metadata.create_all(bind=engine)

db = SessionLocal()
try:
    stock_file = BASE_DIR / "data" / "processed" / "Stock05-05FET6A6018BC46E0FB00013E3A780.csv"
    sales_file = BASE_DIR / "data" / "processed" / "MVSR_202607221653014_Export.csv"

    if not stock_file.exists():
        stock_file = BASE_DIR / "Stock05-05FET6A6018BC46E0FB00013E3A780.csv"
    if not sales_file.exists():
        sales_file = BASE_DIR / "MVSR_202607221653014_Export.csv"

    if stock_file.exists():
        print("Importing stock:", import_file(db, stock_file, folder_hint="stock"))
    if sales_file.exists():
        print("Importing sales:", import_file(db, sales_file, folder_hint="sales"))

    for folder in ("stock", "sales"):
        for f in (INCOMING_DIR / folder).glob("*.csv"):
            print(f"Importing {f.name}:", import_file(db, f, folder_hint=folder))
finally:
    db.close()

print("Done.")

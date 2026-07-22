from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from fastapi import Depends, FastAPI, File, Query, UploadFile
from fastapi.responses import HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.config import UPLOAD_ONLY
from app.database import INCOMING_DIR, SessionLocal, engine, get_db, init_dirs
from app.models import Base
from app.services.analytics import (
    get_category_depletion_chart,
    get_dashboard_snapshot,
    get_dashboard_summary,
    get_import_logs,
    get_product_insights,
    get_sales_trend,
    get_sku_catalog_depletion_chart,
    get_status_distribution,
    get_stock_depletion_chart,
    get_stock_trend,
    get_stockout_alerts,
    get_top_sellers,
    get_top_sellers_chart,
)
from app.services.export import export_dashboard_excel, export_products_excel
from app.services.importer import import_upload, scan_incoming_folder
from app.services.watcher import folder_watcher

BASE_DIR = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = BASE_DIR / "templates"
STATIC_DIR = BASE_DIR / "static"


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_dirs()
    Base.metadata.create_all(bind=engine)

    if not UPLOAD_ONLY:
        db = SessionLocal()
        try:
            scan_incoming_folder(db, INCOMING_DIR)
        finally:
            db.close()
        folder_watcher.start()

    yield

    if not UPLOAD_ONLY:
        folder_watcher.stop()


app = FastAPI(title="Broguy Stock Dashboard", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse)
async def index():
    return (TEMPLATES_DIR / "index.html").read_text(encoding="utf-8")


@app.get("/api/health")
def api_health():
    from app.config import IS_VERCEL

    return {
        "status": "ok",
        "upload_only": UPLOAD_ONLY,
        "platform": "vercel" if IS_VERCEL else "local",
    }


@app.get("/api/config")
def api_config():
    from app.config import IS_VERCEL

    return {
        "upload_only": UPLOAD_ONLY,
        "platform": "vercel" if IS_VERCEL else "local",
        "features": {
            "folder_watch": not UPLOAD_ONLY,
            "folder_scan": not UPLOAD_ONLY,
            "web_upload": True,
            "client_cache": True,
        },
    }


@app.get("/api/snapshot")
def api_snapshot(db: Session = Depends(get_db)):
    return get_dashboard_snapshot(db)


@app.get("/api/summary")
def api_summary(db: Session = Depends(get_db)):
    return get_dashboard_summary(db)


@app.get("/api/products")
def api_products(
    search: str = Query(default=""),
    status: str = Query(default="all"),
    sort_by: str = Query(default="days_remaining"),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=50, ge=10, le=200),
    db: Session = Depends(get_db),
):
    return get_product_insights(
        db, search=search, status_filter=status, sort_by=sort_by, page=page, per_page=per_page
    )


@app.get("/api/trends/stock")
def api_stock_trend(days: int = Query(default=30, ge=7, le=90), db: Session = Depends(get_db)):
    return get_stock_trend(db, days=days)


@app.get("/api/trends/sales")
def api_sales_trend(days: int = Query(default=30, ge=7, le=90), db: Session = Depends(get_db)):
    return get_sales_trend(db, days=days)


@app.get("/api/charts/status")
def api_status_chart(db: Session = Depends(get_db)):
    return get_status_distribution(db)


@app.get("/api/charts/top-sellers")
def api_top_sellers_chart(limit: int = Query(default=15, ge=5, le=30), db: Session = Depends(get_db)):
    return get_top_sellers_chart(db, limit=limit)


@app.get("/api/charts/stock-depletion")
def api_stock_depletion_chart(limit: int = Query(default=15, ge=5, le=30), db: Session = Depends(get_db)):
    return get_stock_depletion_chart(db, limit=limit)


@app.get("/api/charts/category-depletion")
def api_category_depletion_chart(limit: int = Query(default=15, ge=5, le=30), db: Session = Depends(get_db)):
    return get_category_depletion_chart(db, limit=limit)


@app.get("/api/charts/sku-catalog-depletion")
def api_sku_catalog_depletion_chart(limit: int = Query(default=15, ge=5, le=30), db: Session = Depends(get_db)):
    return get_sku_catalog_depletion_chart(db, limit=limit)


@app.get("/api/export/excel/products")
def api_export_products_excel(db: Session = Depends(get_db)):
    buffer = export_products_excel(db)
    filename = f"broguy_produk_{date.today().strftime('%Y%m%d')}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/export/excel/dashboard")
def api_export_dashboard_excel(db: Session = Depends(get_db)):
    buffer = export_dashboard_excel(db)
    filename = f"broguy_dashboard_{date.today().strftime('%Y%m%d')}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/top-sellers")
def api_top_sellers(limit: int = Query(default=10, ge=5, le=50), db: Session = Depends(get_db)):
    return get_top_sellers(db, limit=limit)


@app.get("/api/alerts")
def api_alerts(limit: int = Query(default=20, ge=5, le=100), db: Session = Depends(get_db)):
    return get_stockout_alerts(db, limit=limit)


@app.get("/api/imports")
def api_imports(limit: int = Query(default=20, ge=5, le=100), db: Session = Depends(get_db)):
    return get_import_logs(db, limit=limit)


@app.post("/api/import/scan")
def api_scan_imports(db: Session = Depends(get_db)):
    if UPLOAD_ONLY:
        return {"processed": 0, "results": [], "message": "Scan folder tidak tersedia di mode upload-only"}
    results = scan_incoming_folder(db, INCOMING_DIR)
    return {"processed": len(results), "results": results}


@app.post("/api/import/upload")
async def api_upload_import(
    file: UploadFile = File(...),
    import_type: str = Query(default="auto"),
    db: Session = Depends(get_db),
):
    content = await file.read()
    return import_upload(db, content, file.filename or "upload.csv", import_type)


@app.post("/api/import/upload-batch")
async def api_upload_batch(
    stock_file: UploadFile | None = File(default=None),
    sales_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
):
    results = []
    if stock_file and stock_file.filename:
        content = await stock_file.read()
        results.append(import_upload(db, content, stock_file.filename, "stock"))
    if sales_file and sales_file.filename:
        content = await sales_file.read()
        results.append(import_upload(db, content, sales_file.filename, "sales"))
    if not results:
        return {"status": "error", "message": "Pilih minimal satu file CSV", "results": []}
    return {"status": "success", "results": results}

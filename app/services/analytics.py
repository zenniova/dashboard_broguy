from datetime import date, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import ImportLog, Product, SalesReport, StockHistory
from app.services.categories import get_sku_category, list_categories, load_sku_categories

DAYS_CRITICAL = 7
DAYS_WARNING = 30


def estimate_days_remaining(stok: int, avg_daily: float) -> float | None:
    if stok <= 0:
        return 0.0
    if avg_daily <= 0:
        return None
    return round(stok / avg_daily, 1)


def stockout_status(days: float | None, stok: int) -> str:
    if stok <= 0:
        return "critical"
    if days is None:
        return "healthy"
    if days <= DAYS_CRITICAL:
        return "critical"
    if days <= DAYS_WARNING:
        return "warning"
    return "healthy"


def get_dashboard_summary(db: Session) -> dict:
    total_products = db.query(func.count(Product.id)).scalar() or 0
    total_stock = db.query(func.coalesce(func.sum(Product.stok_tersedia), 0)).scalar() or 0
    total_sales = db.query(func.coalesce(func.sum(Product.penjualan_efektif), 0)).scalar() or 0

    products = db.query(Product).all()
    critical = warning = healthy = 0
    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        status = stockout_status(days, p.stok_tersedia)
        if status == "critical":
            critical += 1
        elif status == "warning":
            warning += 1
        else:
            healthy += 1

    latest_report = db.query(func.max(SalesReport.report_date)).scalar()

    return {
        "total_products": total_products,
        "total_stock": int(total_stock),
        "total_sales": int(total_sales),
        "critical_count": critical,
        "warning_count": warning,
        "healthy_count": healthy,
        "latest_report_date": latest_report.isoformat() if latest_report else None,
        "days_critical": DAYS_CRITICAL,
        "days_warning": DAYS_WARNING,
    }


def get_product_insights(
    db: Session,
    search: str = "",
    status_filter: str = "all",
    sort_by: str = "days_remaining",
    page: int = 1,
    per_page: int = 50,
) -> dict:
    query = db.query(Product)

    if search:
        like = f"%{search}%"
        matching_skus = [
            sku for sku, cat in (load_sku_categories().get("sku_to_category") or {}).items()
            if search.lower() in cat.lower()
        ]
        query = query.filter(
            (Product.master_sku.ilike(like))
            | (Product.nama_produk.ilike(like))
            | (Product.nama_varian.ilike(like))
            | (Product.master_sku.in_(matching_skus) if matching_skus else False)
        )

    products = query.all()
    items = []
    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        status = stockout_status(days, p.stok_tersedia)
        items.append(
            {
                "master_sku": p.master_sku,
                "nama_produk": p.nama_produk or "-",
                "nama_varian": p.nama_varian or "-",
                "kategori": get_sku_category(p.master_sku) or "-",
                "stok_tersedia": p.stok_tersedia,
                "total_penjualan": p.total_penjualan,
                "penjualan_efektif": p.penjualan_efektif,
                "avg_daily_sales": round(p.avg_daily_sales, 2),
                "days_remaining": days,
                "status": status,
                "updated_at": p.updated_at.isoformat() if p.updated_at else None,
            }
        )

    if status_filter == "critical":
        items = [i for i in items if i["status"] == "critical"]
    elif status_filter == "warning":
        items = [i for i in items if i["status"] == "warning"]
    elif status_filter == "healthy":
        items = [i for i in items if i["status"] == "healthy"]

    sort_keys = {
        "days_remaining": lambda x: (x["days_remaining"] is None, x["days_remaining"] or 99999),
        "stok": lambda x: x["stok_tersedia"],
        "sales": lambda x: -x["penjualan_efektif"],
        "avg_daily": lambda x: -x["avg_daily_sales"],
        "sku": lambda x: x["master_sku"],
    }
    items.sort(key=sort_keys.get(sort_by, sort_keys["days_remaining"]))

    total = len(items)
    start = (page - 1) * per_page
    page_items = items[start : start + per_page]

    return {
        "items": page_items,
        "total": total,
        "page": page,
        "per_page": per_page,
        "pages": max(1, (total + per_page - 1) // per_page),
    }


def get_stockout_alerts(db: Session, limit: int = 20) -> list[dict]:
    products = db.query(Product).filter(Product.avg_daily_sales > 0).all()
    alerts = []
    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        status = stockout_status(days, p.stok_tersedia)
        if status in ("critical", "warning"):
            alerts.append(
                {
                    "master_sku": p.master_sku,
                    "nama_produk": p.nama_produk or p.master_sku,
                    "stok_tersedia": p.stok_tersedia,
                    "avg_daily_sales": round(p.avg_daily_sales, 2),
                    "days_remaining": days,
                    "status": status,
                }
            )

    alerts.sort(key=lambda x: (x["days_remaining"] is None, x["days_remaining"] or 99999))
    return alerts[:limit]


def get_top_sellers(db: Session, limit: int = 10) -> list[dict]:
    products = (
        db.query(Product)
        .filter(Product.penjualan_efektif > 0)
        .order_by(Product.penjualan_efektif.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "master_sku": p.master_sku,
            "nama_produk": p.nama_produk or p.master_sku,
            "penjualan_efektif": p.penjualan_efektif,
            "avg_daily_sales": round(p.avg_daily_sales, 2),
            "stok_tersedia": p.stok_tersedia,
        }
        for p in products
    ]


def get_stock_trend(db: Session, days: int = 30) -> dict:
    start_date = date.today() - timedelta(days=days - 1)
    rows = (
        db.query(
            StockHistory.snapshot_date,
            func.sum(StockHistory.stok_tersedia).label("total_stock"),
        )
        .filter(StockHistory.snapshot_date >= start_date)
        .group_by(StockHistory.snapshot_date)
        .order_by(StockHistory.snapshot_date.asc())
        .all()
    )
    return {
        "labels": [row.snapshot_date.isoformat() for row in rows],
        "total_stock": [int(row.total_stock or 0) for row in rows],
    }


def get_sales_trend(db: Session, days: int = 30) -> dict:
    start_date = date.today() - timedelta(days=days - 1)
    rows = (
        db.query(
            SalesReport.report_date,
            func.sum(SalesReport.penjualan_efektif).label("units"),
            func.sum(SalesReport.total_revenue).label("revenue"),
        )
        .filter(SalesReport.report_date >= start_date)
        .group_by(SalesReport.report_date)
        .order_by(SalesReport.report_date.asc())
        .all()
    )
    return {
        "labels": [row.report_date.isoformat() for row in rows],
        "units": [int(row.units or 0) for row in rows],
        "revenue": [int(row.revenue or 0) for row in rows],
    }


def get_status_distribution(db: Session) -> dict:
    products = db.query(Product).all()
    counts = {"critical": 0, "warning": 0, "healthy": 0}
    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        status = stockout_status(days, p.stok_tersedia)
        counts[status] += 1
    return {
        "labels": ["Kritis", "Perhatian", "Aman"],
        "values": [counts["critical"], counts["warning"], counts["healthy"]],
        "colors": ["#ef4444", "#eab308", "#22c55e"],
    }


def get_top_sellers_chart(db: Session, limit: int = 15) -> dict:
    sellers = get_top_sellers(db, limit=limit)
    return {
        "labels": [s["master_sku"][:20] for s in sellers],
        "values": [s["penjualan_efektif"] for s in sellers],
        "full_labels": [s["nama_produk"] for s in sellers],
    }


def get_stock_depletion_chart(db: Session, limit: int = 15) -> dict:
    products = db.query(Product).filter(Product.avg_daily_sales > 0).all()
    items = []
    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        if days is None:
            continue
        if p.stok_tersedia <= 0:
            continue
        if days <= 30:
            items.append({
                "label": p.master_sku[:24],
                "days": days,
                "nama": p.nama_produk or p.master_sku,
                "stok": p.stok_tersedia,
                "avg_daily": round(p.avg_daily_sales, 2),
            })
    items.sort(key=lambda x: x["days"])
    items = items[:limit]
    return {
        "labels": [i["label"] for i in items],
        "values": [i["days"] for i in items],
        "full_labels": [i["nama"] for i in items],
        "stok": [i["stok"] for i in items],
        "avg_daily": [i["avg_daily"] for i in items],
    }


def get_category_depletion_chart(db: Session, limit: int = 15) -> dict:
    """Aggregate stockout risk by Nama Master Produk (nama_produk from sales/stock)."""
    products = db.query(Product).filter(Product.avg_daily_sales > 0).all()
    categories: dict[str, dict] = {}

    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        if days is None or p.stok_tersedia <= 0 or days > 30:
            continue

        nama = (p.nama_produk or p.master_sku).strip() or p.master_sku
        bucket = categories.setdefault(
            nama,
            {"stok": 0, "avg_daily": 0.0, "sku_count": 0, "min_days": None},
        )
        bucket["stok"] += p.stok_tersedia
        bucket["avg_daily"] += p.avg_daily_sales
        bucket["sku_count"] += 1
        bucket["min_days"] = days if bucket["min_days"] is None else min(bucket["min_days"], days)

    items = []
    for nama, bucket in categories.items():
        days = estimate_days_remaining(bucket["stok"], bucket["avg_daily"])
        if days is None:
            continue
        items.append({
            "label": nama[:40] + ("…" if len(nama) > 40 else ""),
            "full_label": nama,
            "days": days,
            "min_days": round(bucket["min_days"], 1) if bucket["min_days"] is not None else days,
            "stok": bucket["stok"],
            "avg_daily": round(bucket["avg_daily"], 2),
            "sku_count": bucket["sku_count"],
        })

    items.sort(key=lambda x: x["days"])
    items = items[:limit]
    return {
        "labels": [i["label"] for i in items],
        "values": [i["days"] for i in items],
        "full_labels": [i["full_label"] for i in items],
        "stok": [i["stok"] for i in items],
        "avg_daily": [i["avg_daily"] for i in items],
        "sku_count": [i["sku_count"] for i in items],
        "min_days": [i["min_days"] for i in items],
    }


def get_sku_catalog_depletion_chart(db: Session, limit: int = 15) -> dict:
    """Stockout risk grouped by baked-in Nama SKU category (SKU PRODUK mapping)."""
    products = db.query(Product).filter(Product.avg_daily_sales > 0).all()
    categories: dict[str, dict] = {}

    for p in products:
        days = estimate_days_remaining(p.stok_tersedia, p.avg_daily_sales)
        if days is None or p.stok_tersedia <= 0 or days > 30:
            continue

        kategori = get_sku_category(p.master_sku)
        if not kategori:
            continue

        bucket = categories.setdefault(
            kategori,
            {"stok": 0, "avg_daily": 0.0, "sku_count": 0, "min_days": None},
        )
        bucket["stok"] += p.stok_tersedia
        bucket["avg_daily"] += p.avg_daily_sales
        bucket["sku_count"] += 1
        bucket["min_days"] = days if bucket["min_days"] is None else min(bucket["min_days"], days)

    items = []
    for nama, bucket in categories.items():
        days = estimate_days_remaining(bucket["stok"], bucket["avg_daily"])
        if days is None:
            continue
        items.append({
            "label": nama[:40] + ("…" if len(nama) > 40 else ""),
            "full_label": nama,
            "days": days,
            "min_days": round(bucket["min_days"], 1) if bucket["min_days"] is not None else days,
            "stok": bucket["stok"],
            "avg_daily": round(bucket["avg_daily"], 2),
            "sku_count": bucket["sku_count"],
        })

    items.sort(key=lambda x: x["days"])
    items = items[:limit]
    return {
        "labels": [i["label"] for i in items],
        "values": [i["days"] for i in items],
        "full_labels": [i["full_label"] for i in items],
        "stok": [i["stok"] for i in items],
        "avg_daily": [i["avg_daily"] for i in items],
        "sku_count": [i["sku_count"] for i in items],
        "min_days": [i["min_days"] for i in items],
    }


def get_sku_catalog_summary(db: Session) -> dict:
    mapping = load_sku_categories().get("sku_to_category") or {}
    products = db.query(Product).all()
    matched = 0
    by_cat: dict[str, int] = {}
    for p in products:
        cat = mapping.get(p.master_sku)
        if not cat:
            continue
        matched += 1
        by_cat[cat] = by_cat.get(cat, 0) + 1

    top = sorted(by_cat.items(), key=lambda x: -x[1])[:15]
    return {
        "catalog_skus": len(mapping),
        "catalog_categories": len(list_categories()),
        "matched_products": matched,
        "top_categories": {
            "labels": [c for c, _ in top],
            "values": [n for _, n in top],
        },
    }


def get_import_logs(db: Session, limit: int = 20) -> list[dict]:
    logs = db.query(ImportLog).order_by(ImportLog.imported_at.desc()).limit(limit).all()
    return [
        {
            "filename": log.filename,
            "import_type": log.import_type,
            "records_count": log.records_count,
            "status": log.status,
            "message": log.message,
            "imported_at": log.imported_at.isoformat(),
        }
        for log in logs
    ]


def get_dashboard_snapshot(db: Session) -> dict:
    """Full dashboard payload for client-side caching (stable across menu navigation)."""
    products = get_product_insights(db, per_page=10000)
    return {
        "summary": get_dashboard_summary(db),
        "products": products["items"],
        "alerts": get_stockout_alerts(db, limit=20),
        "top_sellers": get_top_sellers(db, limit=10),
        "stock_trend": get_stock_trend(db, days=30),
        "sales_trend": get_sales_trend(db, days=30),
        "status_chart": get_status_distribution(db),
        "top_sellers_chart": get_top_sellers_chart(db, limit=15),
        "depletion_chart": get_stock_depletion_chart(db, limit=15),
        "category_depletion_chart": get_category_depletion_chart(db, limit=15),
        "sku_catalog_depletion_chart": get_sku_catalog_depletion_chart(db, limit=15),
        "sku_catalog_summary": get_sku_catalog_summary(db),
        "imports": get_import_logs(db, limit=50),
        "captured_at": date.today().isoformat(),
    }

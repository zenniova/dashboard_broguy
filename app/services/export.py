from datetime import date
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from app.services.analytics import (
    estimate_days_remaining,
    get_dashboard_summary,
    get_product_insights,
    get_stockout_alerts,
    get_top_sellers,
    stockout_status,
)

HEADER_FILL = PatternFill(start_color="1E3A5F", end_color="1E3A5F", fill_type="solid")
HEADER_FONT = Font(bold=True, color="FFFFFF", size=11)
THIN_BORDER = Border(
    left=Side(style="thin", color="D1D5DB"),
    right=Side(style="thin", color="D1D5DB"),
    top=Side(style="thin", color="D1D5DB"),
    bottom=Side(style="thin", color="D1D5DB"),
)
STATUS_LABELS = {"healthy": "Aman", "warning": "Perhatian", "critical": "Kritis"}


def _style_header_row(ws, row: int, col_count: int):
    for col in range(1, col_count + 1):
        cell = ws.cell(row=row, column=col)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = THIN_BORDER


def _auto_width(ws, min_width: int = 12, max_width: int = 45):
    for col_cells in ws.columns:
        length = max(len(str(cell.value or "")) for cell in col_cells)
        ws.column_dimensions[get_column_letter(col_cells[0].column)].width = min(
            max(length + 2, min_width), max_width
        )


def _get_all_products(db: Session) -> list[dict]:
    return get_product_insights(db, per_page=10000)["items"]


def _format_days(days: float | None) -> str:
    if days is None:
        return "Tidak ada penjualan"
    if days == 0:
        return "Habis"
    return f"{days} hari"


def export_products_excel(db: Session) -> BytesIO:
    wb = Workbook()
    ws = wb.active
    ws.title = "Analisis Produk"

    headers = [
        "MSKU", "Nama Produk", "Kategori", "Varian", "Stok Tersedia",
        "Total Penjualan", "Penjualan Efektif", "Avg/Hari",
        "Estimasi Habis", "Status",
    ]
    ws.append(headers)
    _style_header_row(ws, 1, len(headers))

    for item in _get_all_products(db):
        ws.append([
            item["master_sku"],
            item["nama_produk"],
            item.get("kategori") or "-",
            item["nama_varian"],
            item["stok_tersedia"],
            item["total_penjualan"],
            item["penjualan_efektif"],
            item["avg_daily_sales"],
            _format_days(item["days_remaining"]),
            STATUS_LABELS.get(item["status"], item["status"]),
        ])

    _auto_width(ws)
    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    return buffer


def export_dashboard_excel(db: Session) -> BytesIO:
    wb = Workbook()
    summary = get_dashboard_summary(db)
    today = date.today().strftime("%Y-%m-%d")

    ws_summary = wb.active
    ws_summary.title = "Ringkasan"
    ws_summary.append(["BROGUY STOCK & SALES DASHBOARD"])
    ws_summary["A1"].font = Font(bold=True, size=16, color="1E3A5F")
    ws_summary.append([f"Tanggal Export: {today}"])
    if summary.get("latest_report_date"):
        ws_summary.append([f"Data Penjualan Terakhir: {summary['latest_report_date']}"])
    ws_summary.append([])
    ws_summary.append(["Metrik", "Nilai"])
    _style_header_row(ws_summary, ws_summary.max_row, 2)
    metrics = [
        ("Total Produk", summary["total_products"]),
        ("Total Stok", summary["total_stock"]),
        ("Total Penjualan Efektif", summary["total_sales"]),
        ("Stok Kritis (≤7 hari)", summary["critical_count"]),
        ("Stok Perhatian (≤30 hari)", summary["warning_count"]),
        ("Stok Aman", summary["healthy_count"]),
    ]
    for label, value in metrics:
        ws_summary.append([label, value])
    _auto_width(ws_summary)

    ws_products = wb.create_sheet("Semua Produk")
    headers = [
        "MSKU", "Nama Produk", "Kategori", "Varian", "Stok", "Total Penjualan",
        "Penjualan Efektif", "Avg/Hari", "Estimasi Habis", "Status",
    ]
    ws_products.append(headers)
    _style_header_row(ws_products, 1, len(headers))
    for item in _get_all_products(db):
        ws_products.append([
            item["master_sku"], item["nama_produk"], item.get("kategori") or "-", item["nama_varian"],
            item["stok_tersedia"], item["total_penjualan"], item["penjualan_efektif"],
            item["avg_daily_sales"], _format_days(item["days_remaining"]),
            STATUS_LABELS.get(item["status"], item["status"]),
        ])
    _auto_width(ws_products)

    ws_alerts = wb.create_sheet("Stok Segera Habis")
    alert_headers = ["MSKU", "Nama Produk", "Stok", "Avg/Hari", "Estimasi Habis", "Status"]
    ws_alerts.append(alert_headers)
    _style_header_row(ws_alerts, 1, len(alert_headers))
    for alert in get_stockout_alerts(db, limit=500):
        ws_alerts.append([
            alert["master_sku"], alert["nama_produk"], alert["stok_tersedia"],
            alert["avg_daily_sales"], _format_days(alert["days_remaining"]),
            STATUS_LABELS.get(alert["status"], alert["status"]),
        ])
    _auto_width(ws_alerts)

    ws_top = wb.create_sheet("Top Penjualan")
    top_headers = ["Rank", "MSKU", "Nama Produk", "Penjualan Efektif", "Avg/Hari", "Stok"]
    ws_top.append(top_headers)
    _style_header_row(ws_top, 1, len(top_headers))
    for i, seller in enumerate(get_top_sellers(db, limit=50), 1):
        ws_top.append([
            i, seller["master_sku"], seller["nama_produk"],
            seller["penjualan_efektif"], seller["avg_daily_sales"], seller["stok_tersedia"],
        ])
    _auto_width(ws_top)

    buffer = BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    return buffer

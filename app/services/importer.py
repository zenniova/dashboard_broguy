import csv
import re
import shutil
import tempfile
from datetime import date, datetime
from pathlib import Path

from sqlalchemy.orm import Session

from app.config import UPLOAD_ONLY
from app.database import PROCESSED_DIR
from app.models import ImportLog, Product, SalesReport, StockHistory


def parse_date_from_filename(filename: str) -> date | None:
    match = re.search(r"(\d{8})", filename)
    if not match:
        return None
    try:
        return datetime.strptime(match.group(1), "%Y%m%d").date()
    except ValueError:
        return None


def read_csv_rows(filepath: Path) -> list[dict[str, str]]:
    with filepath.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        return [row for row in reader if any(value and value.strip() for value in row.values())]


def read_excel_rows(filepath: Path) -> list[dict[str, str]]:
    from openpyxl import load_workbook

    workbook = load_workbook(filepath, read_only=True, data_only=True)
    sheet = workbook.active
    rows_iter = sheet.iter_rows(values_only=True)
    try:
        headers = next(rows_iter)
    except StopIteration:
        workbook.close()
        return []

    keys = [str(h).strip() if h is not None else f"col_{i}" for i, h in enumerate(headers)]
    result = []
    for values in rows_iter:
        row = {}
        has_value = False
        for key, value in zip(keys, values):
            text = "" if value is None else str(value).strip()
            row[key] = text
            if text:
                has_value = True
        if has_value:
            result.append(row)
    workbook.close()
    return result


SUPPORTED_EXTENSIONS = {".csv", ".xlsx", ".xlsm"}


def read_table_rows(filepath: Path) -> list[dict[str, str]]:
    suffix = filepath.suffix.lower()
    if suffix == ".csv":
        return read_csv_rows(filepath)
    if suffix in {".xlsx", ".xlsm"}:
        return read_excel_rows(filepath)
    raise ValueError(f"Format file tidak didukung: {suffix}")


def normalize_key(key: str) -> str:
    return key.strip().lower().replace(" ", "_")


def get_row_value(row: dict[str, str], *candidates: str) -> str:
    normalized = {normalize_key(k): v.strip() for k, v in row.items() if k}
    for candidate in candidates:
        value = normalized.get(normalize_key(candidate))
        if value:
            return value
    return ""


def parse_int(value: str) -> int:
    if not value:
        return 0
    cleaned = value.replace(",", "").replace("%", "").strip()
    try:
        return int(float(cleaned))
    except ValueError:
        return 0


def parse_float(value: str) -> float:
    if not value:
        return 0.0
    cleaned = value.replace(",", "").replace("%", "").strip()
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def should_skip_duplicate(db: Session, filename: str) -> bool:
    if UPLOAD_ONLY:
        return False
    return (
        db.query(ImportLog)
        .filter(ImportLog.filename == filename, ImportLog.status == "success")
        .first()
        is not None
    )


def log_import(
    db: Session,
    filename: str,
    import_type: str,
    records_count: int,
    status: str = "success",
    message: str | None = None,
) -> None:
    db.add(
        ImportLog(
            filename=filename,
            import_type=import_type,
            records_count=records_count,
            status=status,
            message=message,
        )
    )


def finalize_import_file(filepath: Path) -> None:
    if not filepath.exists():
        return
    if UPLOAD_ONLY:
        filepath.unlink(missing_ok=True)
        return
    destination = PROCESSED_DIR / filepath.name
    counter = 1
    while destination.exists():
        destination = PROCESSED_DIR / f"{filepath.stem}_{counter}{filepath.suffix}"
        counter += 1
    shutil.move(str(filepath), str(destination))


def detect_file_type(filename: str, folder_hint: str | None = None) -> str | None:
    lowered = filename.lower()
    if folder_hint in ("stock", "sales"):
        return folder_hint
    if "mvsr" in lowered:
        return "sales"
    if "stock" in lowered:
        return "stock"
    return None


def import_stock_csv(db: Session, filepath: Path, snapshot_date: date | None = None) -> dict:
    filename = filepath.name
    if should_skip_duplicate(db, filename):
        return {"status": "skipped", "message": "File sudah pernah diimport", "records": 0}

    rows = read_table_rows(filepath)
    snapshot_date = snapshot_date or parse_date_from_filename(filename) or date.today()
    updated = 0

    for row in rows:
        master_sku = get_row_value(row, "Master SKU", "master_sku", "MSKU")
        if not master_sku:
            continue

        nama_produk = get_row_value(row, "Nama Produk", "nama_produk")
        nama_varian = get_row_value(row, "Nama Varian", "nama_varian")
        stok_tersedia = parse_int(get_row_value(row, "Stok Tersedia", "stok_tersedia"))
        stok_promosi = parse_int(get_row_value(row, "Stok Promosi", "stok_promosi"))
        stok_cadangan = parse_int(get_row_value(row, "Stok Cadangan", "stok_cadangan"))
        stok_gudang = parse_int(get_row_value(row, "Stok Gudang", "stok_gudang"))

        product = db.query(Product).filter(Product.master_sku == master_sku).first()
        if product:
            product.nama_produk = nama_produk or product.nama_produk
            product.nama_varian = nama_varian or product.nama_varian
            product.stok_tersedia = stok_tersedia
            product.stok_promosi = stok_promosi
            product.stok_cadangan = stok_cadangan
            product.stok_gudang = stok_gudang
            product.updated_at = datetime.utcnow()
        else:
            db.add(
                Product(
                    master_sku=master_sku,
                    nama_produk=nama_produk,
                    nama_varian=nama_varian,
                    stok_tersedia=stok_tersedia,
                    stok_promosi=stok_promosi,
                    stok_cadangan=stok_cadangan,
                    stok_gudang=stok_gudang,
                )
            )

        history = (
            db.query(StockHistory)
            .filter(
                StockHistory.snapshot_date == snapshot_date,
                StockHistory.master_sku == master_sku,
            )
            .first()
        )
        if history:
            history.stok_tersedia = stok_tersedia
            history.stok_promosi = stok_promosi
            history.stok_cadangan = stok_cadangan
        else:
            db.add(
                StockHistory(
                    snapshot_date=snapshot_date,
                    master_sku=master_sku,
                    stok_tersedia=stok_tersedia,
                    stok_promosi=stok_promosi,
                    stok_cadangan=stok_cadangan,
                )
            )
        updated += 1

    log_import(db, filename, "stock", updated)
    db.commit()
    finalize_import_file(filepath)
    return {"status": "success", "message": "Stok berhasil diupdate", "records": updated}


def import_mvsr_csv(db: Session, filepath: Path, report_date: date | None = None) -> dict:
    filename = filepath.name
    if should_skip_duplicate(db, filename):
        return {"status": "skipped", "message": "File sudah pernah diimport", "records": 0}

    rows = read_table_rows(filepath)
    report_date = report_date or parse_date_from_filename(filename) or date.today()
    imported = 0

    for row in rows:
        master_sku = get_row_value(row, "MSKU", "Master SKU", "master_sku")
        if not master_sku:
            continue

        nama_produk = get_row_value(row, "Nama Master Produk", "nama_master_produk", "Nama Produk")
        nama_varian = get_row_value(row, "Nama Variasi", "nama_variasi")
        total_penjualan = parse_int(get_row_value(row, "Total Penjualan Produk", "total_penjualan_produk"))
        penjualan_efektif = parse_int(
            get_row_value(row, "Penjualan Efektif Produk", "penjualan_efektif_produk")
        )
        avg_daily = parse_float(
            get_row_value(row, "Rata-rata penjualan harian", "rata-rata_penjualan_harian")
        )
        total_revenue = parse_int(get_row_value(row, "Total Penjualan", "total_penjualan"))

        report = (
            db.query(SalesReport)
            .filter(SalesReport.report_date == report_date, SalesReport.master_sku == master_sku)
            .first()
        )
        if report:
            report.nama_produk = nama_produk
            report.nama_varian = nama_varian
            report.total_penjualan = total_penjualan
            report.penjualan_efektif = penjualan_efektif
            report.avg_daily_sales = avg_daily
            report.total_revenue = total_revenue
        else:
            db.add(
                SalesReport(
                    report_date=report_date,
                    master_sku=master_sku,
                    nama_produk=nama_produk,
                    nama_varian=nama_varian,
                    total_penjualan=total_penjualan,
                    penjualan_efektif=penjualan_efektif,
                    avg_daily_sales=avg_daily,
                    total_revenue=total_revenue,
                )
            )

        product = db.query(Product).filter(Product.master_sku == master_sku).first()
        if product:
            product.nama_produk = nama_produk or product.nama_produk
            product.nama_varian = nama_varian or product.nama_varian
            product.total_penjualan = total_penjualan
            product.penjualan_efektif = penjualan_efektif
            product.avg_daily_sales = avg_daily
            product.updated_at = datetime.utcnow()
        else:
            db.add(
                Product(
                    master_sku=master_sku,
                    nama_produk=nama_produk,
                    nama_varian=nama_varian,
                    total_penjualan=total_penjualan,
                    penjualan_efektif=penjualan_efektif,
                    avg_daily_sales=avg_daily,
                )
            )

        imported += 1

    log_import(db, filename, "sales", imported)
    db.commit()
    finalize_import_file(filepath)
    return {"status": "success", "message": "Laporan penjualan berhasil diimport", "records": imported}


def import_file(db: Session, filepath: Path, folder_hint: str | None = None) -> dict:
    if not filepath.exists() or filepath.suffix.lower() not in SUPPORTED_EXTENSIONS:
        return {"status": "ignored", "message": "Format harus CSV atau Excel (.xlsx)"}

    file_type = detect_file_type(filepath.name, folder_hint)
    if file_type == "stock":
        return import_stock_csv(db, filepath)
    if file_type == "sales":
        return import_mvsr_csv(db, filepath)

    return {"status": "ignored", "message": "Tidak bisa mendeteksi tipe file"}


def import_upload(
    db: Session,
    content: bytes,
    filename: str,
    import_type: str = "auto",
) -> dict:
    suffix = Path(filename).suffix.lower()
    if suffix not in SUPPORTED_EXTENSIONS:
        return {
            "status": "error",
            "message": "Format harus CSV atau Excel (.xlsx / .xlsm)",
            "records": 0,
        }

    hint = import_type if import_type != "auto" else None
    file_type = detect_file_type(filename, hint)
    if not file_type:
        return {
            "status": "error",
            "message": "Tidak bisa mendeteksi tipe file. Pilih tipe Stok/Penjualan manual.",
            "records": 0,
        }

    tmp_dir = Path(tempfile.gettempdir()) / "broguy_uploads"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    filepath = tmp_dir / filename
    filepath.write_bytes(content)

    try:
        return import_file(db, filepath, folder_hint=file_type)
    finally:
        filepath.unlink(missing_ok=True)


def scan_incoming_folder(db: Session, incoming_root: Path) -> list[dict]:
    results = []
    for hint, folder in [("stock", incoming_root / "stock"), ("sales", incoming_root / "sales")]:
        if not folder.exists():
            continue
        files = []
        for ext in SUPPORTED_EXTENSIONS:
            files.extend(folder.glob(f"*{ext}"))
        for filepath in sorted(files):
            results.append(import_file(db, filepath, folder_hint=hint))
    return results

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    master_sku: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    nama_produk: Mapped[str | None] = mapped_column(String(255), nullable=True)
    nama_varian: Mapped[str | None] = mapped_column(String(120), nullable=True)
    stok_tersedia: Mapped[int] = mapped_column(Integer, default=0)
    stok_promosi: Mapped[int] = mapped_column(Integer, default=0)
    stok_cadangan: Mapped[int] = mapped_column(Integer, default=0)
    stok_gudang: Mapped[int] = mapped_column(Integer, default=0)
    total_penjualan: Mapped[int] = mapped_column(Integer, default=0)
    penjualan_efektif: Mapped[int] = mapped_column(Integer, default=0)
    avg_daily_sales: Mapped[float] = mapped_column(Float, default=0.0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class StockHistory(Base):
    __tablename__ = "stock_history"
    __table_args__ = (UniqueConstraint("snapshot_date", "master_sku"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    snapshot_date: Mapped[date] = mapped_column(Date, index=True)
    master_sku: Mapped[str] = mapped_column(String(120), index=True)
    stok_tersedia: Mapped[int] = mapped_column(Integer, default=0)
    stok_promosi: Mapped[int] = mapped_column(Integer, default=0)
    stok_cadangan: Mapped[int] = mapped_column(Integer, default=0)


class SalesReport(Base):
    __tablename__ = "sales_reports"
    __table_args__ = (UniqueConstraint("report_date", "master_sku"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    report_date: Mapped[date] = mapped_column(Date, index=True)
    master_sku: Mapped[str] = mapped_column(String(120), index=True)
    nama_produk: Mapped[str | None] = mapped_column(String(255), nullable=True)
    nama_varian: Mapped[str | None] = mapped_column(String(120), nullable=True)
    total_penjualan: Mapped[int] = mapped_column(Integer, default=0)
    penjualan_efektif: Mapped[int] = mapped_column(Integer, default=0)
    avg_daily_sales: Mapped[float] = mapped_column(Float, default=0.0)
    total_revenue: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class ImportLog(Base):
    __tablename__ = "import_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    filename: Mapped[str] = mapped_column(String(255))
    import_type: Mapped[str] = mapped_column(String(20))
    records_count: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="success")
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    imported_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

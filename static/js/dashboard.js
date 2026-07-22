let currentPage = 1;
const charts = {};
let appConfig = { upload_only: false, features: { folder_watch: true, folder_scan: true } };
let dataStore = null;

const CACHE_KEY = "broguy_dashboard_cache_v1";
const STATUS_LABELS = { healthy: "Aman", warning: "Perhatian", critical: "Kritis" };
const CHART_COLORS = {
  primary: "#3b82f6",
  purple: "#8b5cf6",
  success: "#10b981",
  warning: "#f59e0b",
  critical: "#ef4444",
};

const chartDefaults = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { labels: { color: "#8fa3bf", font: { size: 11 } } },
    tooltip: {
      backgroundColor: "#1c2740",
      borderColor: "#2a3f5f",
      borderWidth: 1,
      titleColor: "#f0f4f8",
      bodyColor: "#8fa3bf",
      padding: 10,
    },
  },
};

function formatNumber(n) {
  return new Intl.NumberFormat("id-ID").format(n);
}

function formatDate(iso) {
  if (!iso) return "-";
  return new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

function formatDays(days) {
  if (days === null || days === undefined) return "∞";
  if (days === 0) return "Habis";
  return `${days} hari`;
}

function showToast(message, type = "success") {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  setTimeout(() => toast.classList.remove("show"), 3500);
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function destroyChart(id) {
  if (charts[id]) {
    charts[id].destroy();
    delete charts[id];
  }
}

function makeChart(id, config) {
  destroyChart(id);
  const ctx = document.getElementById(id);
  if (!ctx) return null;
  charts[id] = new Chart(ctx.getContext("2d"), config);
  return charts[id];
}

function hasStore() {
  return !!(dataStore && Array.isArray(dataStore.products) && dataStore.products.length > 0);
}

function saveCache(store) {
  dataStore = store;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(store));
  } catch (err) {
    console.warn("Cache save failed", err);
  }
}

function loadCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.products) && parsed.products.length > 0) {
      dataStore = parsed;
      return parsed;
    }
  } catch (err) {
    console.warn("Cache load failed", err);
  }
  return null;
}

function preferCache() {
  return appConfig.upload_only || appConfig.platform === "vercel";
}

async function fetchSnapshot() {
  return fetchJSON("/api/snapshot");
}

async function refreshSnapshotFromApi({ force = false } = {}) {
  try {
    const snapshot = await fetchSnapshot();
    const hasData = Array.isArray(snapshot.products) && snapshot.products.length > 0;
    if (hasData || force || !hasStore()) {
      if (hasData || force) saveCache(snapshot);
    }
    return snapshot;
  } catch (err) {
    console.warn("Snapshot fetch failed", err);
    return null;
  }
}

function renderSummary(data) {
  if (!data) return;
  document.getElementById("kpi-products").textContent = formatNumber(data.total_products);
  document.getElementById("kpi-stock").textContent = formatNumber(data.total_stock);
  document.getElementById("kpi-sales").textContent = formatNumber(data.total_sales);
  document.getElementById("kpi-critical").textContent = formatNumber(data.critical_count);
  document.getElementById("kpi-warning").textContent = formatNumber(data.warning_count);
  document.getElementById("kpi-healthy").textContent = formatNumber(data.healthy_count);
  if (data.latest_report_date) {
    document.getElementById("report-date-label").textContent =
      `Data penjualan terakhir: ${formatDate(data.latest_report_date)}`;
  }
}

function renderAlerts(alerts) {
  const list = document.getElementById("alert-list");
  if (!alerts || !alerts.length) {
    list.innerHTML = '<div class="loading">Tidak ada produk yang segera habis</div>';
    return;
  }
  list.innerHTML = alerts.map((a) => `
    <div class="alert-item">
      <div>
        <div style="font-size:13px;font-weight:500">${a.nama_produk}</div>
        <div class="alert-sku">${a.master_sku}</div>
      </div>
      <div style="text-align:right">
        <div class="alert-stock ${a.status}">${formatDays(a.days_remaining)}</div>
        <div style="font-size:11px;color:var(--text-muted)">Stok: ${formatNumber(a.stok_tersedia)} · ${a.avg_daily_sales}/hari</div>
      </div>
    </div>`).join("");
}

function renderTopSellers(sellers) {
  const el = document.getElementById("top-sellers-list");
  if (!sellers || !sellers.length) {
    el.innerHTML = '<div class="loading">Belum ada data penjualan</div>';
    return;
  }
  el.innerHTML = sellers.map((s, i) => `
    <div class="alert-item">
      <div>
        <div style="font-size:13px;font-weight:500">#${i + 1} ${s.nama_produk}</div>
        <div class="alert-sku">${s.master_sku}</div>
      </div>
      <div style="text-align:right">
        <div style="font-weight:700;color:var(--accent-light)">${formatNumber(s.penjualan_efektif)}</div>
        <div style="font-size:11px;color:var(--text-muted)">${s.avg_daily_sales}/hari · Stok: ${formatNumber(s.stok_tersedia)}</div>
      </div>
    </div>`).join("");
}

function renderStockChart(canvasId, stockData, options = {}) {
  makeChart(canvasId, {
    type: "line",
    data: {
      labels: (stockData.labels || []).map(formatDate),
      datasets: [{
        label: "Total Stok",
        data: stockData.total_stock || [],
        borderColor: CHART_COLORS.primary,
        backgroundColor: "rgba(59,130,246,0.08)",
        fill: true,
        tension: 0.4,
        pointRadius: options.pointRadius ?? 0,
        borderWidth: 2,
      }],
    },
    options: {
      ...chartDefaults,
      plugins: options.hideLegend
        ? { ...chartDefaults.plugins, legend: { display: false } }
        : chartDefaults.plugins,
      scales: {
        x: { grid: { color: "rgba(255,255,255,0.03)" }, ticks: { color: "#5a6f8a", maxTicksLimit: options.maxTicks || 8 } },
        y: { grid: { color: "rgba(255,255,255,0.03)" }, ticks: { color: "#5a6f8a" } },
      },
    },
  });
}

function renderStatusChart(canvasId, statusData, cutout = "65%") {
  makeChart(canvasId, {
    type: "doughnut",
    data: {
      labels: statusData.labels || [],
      datasets: [{
        data: statusData.values || [],
        backgroundColor: statusData.colors || [CHART_COLORS.critical, CHART_COLORS.warning, CHART_COLORS.success],
        borderWidth: 0,
        hoverOffset: 6,
      }],
    },
    options: {
      ...chartDefaults,
      cutout,
      plugins: {
        ...chartDefaults.plugins,
        legend: { position: "bottom", labels: { color: "#8fa3bf", padding: 12, font: { size: 11 } } },
      },
    },
  });
}

function renderSalesChart(canvasId, salesData) {
  makeChart(canvasId, {
    type: "bar",
    data: {
      labels: (salesData.labels || []).map(formatDate),
      datasets: [{
        label: "Penjualan Efektif",
        data: salesData.units || [],
        backgroundColor: CHART_COLORS.purple,
        borderRadius: 6,
      }],
    },
    options: {
      ...chartDefaults,
      plugins: { ...chartDefaults.plugins, legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#5a6f8a" } },
        y: { grid: { color: "rgba(255,255,255,0.03)" }, ticks: { color: "#5a6f8a" } },
      },
    },
  });
}

function renderTopSellersChart(canvasId, topData) {
  makeChart(canvasId, {
    type: "bar",
    data: {
      labels: topData.labels || [],
      datasets: [{
        label: "Penjualan Efektif",
        data: topData.values || [],
        backgroundColor: (topData.values || []).map((_, i) => `hsl(${220 - i * 8}, 70%, ${55 + i}%)`),
        borderRadius: 4,
      }],
    },
    options: {
      indexAxis: "y",
      ...chartDefaults,
      plugins: {
        ...chartDefaults.plugins,
        legend: { display: false },
        tooltip: {
          ...chartDefaults.plugins.tooltip,
          callbacks: {
            title: (items) => (topData.full_labels || [])[items[0].dataIndex] || items[0].label,
          },
        },
      },
      scales: {
        x: { grid: { color: "rgba(255,255,255,0.03)" }, ticks: { color: "#5a6f8a" } },
        y: { grid: { display: false }, ticks: { color: "#8fa3bf", font: { size: 10 } } },
      },
    },
  });
}

function renderDepletionChart(depletionData) {
  const depletionColors = (depletionData.values || []).map((v) =>
    v <= 7 ? CHART_COLORS.critical : v <= 30 ? CHART_COLORS.warning : CHART_COLORS.success
  );
  const depletionContainer = document.getElementById("chart-depletion").parentElement;
  let depletionEmpty = depletionContainer.querySelector(".chart-empty");

  if (!(depletionData.labels || []).length) {
    if (!depletionEmpty) {
      depletionEmpty = document.createElement("div");
      depletionEmpty.className = "chart-empty";
      depletionEmpty.textContent = "Tidak ada produk dengan stok tersisa ≤30 hari";
      depletionContainer.appendChild(depletionEmpty);
    }
    depletionEmpty.style.display = "flex";
    document.getElementById("chart-depletion").style.display = "none";
    destroyChart("chart-depletion");
    return;
  }

  if (depletionEmpty) depletionEmpty.style.display = "none";
  document.getElementById("chart-depletion").style.display = "block";

  makeChart("chart-depletion", {
    type: "bar",
    data: {
      labels: depletionData.labels,
      datasets: [{
        label: "Hari Tersisa",
        data: depletionData.values,
        backgroundColor: depletionColors,
        borderRadius: 4,
      }],
    },
    options: {
      indexAxis: "y",
      ...chartDefaults,
      plugins: {
        ...chartDefaults.plugins,
        legend: { display: false },
        tooltip: {
          ...chartDefaults.plugins.tooltip,
          callbacks: {
            title: (items) => (depletionData.full_labels || [])[items[0].dataIndex] || items[0].label,
            label: (item) => {
              const idx = item.dataIndex;
              const lines = [` ${item.raw} hari tersisa`];
              if (depletionData.stok) lines.push(` Stok: ${depletionData.stok[idx]}`);
              if (depletionData.avg_daily) lines.push(` Avg: ${depletionData.avg_daily[idx]}/hari`);
              return lines;
            },
          },
        },
      },
      scales: {
        x: {
          min: 0,
          grid: { color: "rgba(255,255,255,0.03)" },
          ticks: { color: "#5a6f8a" },
          title: { display: true, text: "Hari Tersisa", color: "#5a6f8a" },
        },
        y: { grid: { display: false }, ticks: { color: "#8fa3bf", font: { size: 10 } } },
      },
    },
  });
}

function getFilteredProducts() {
  if (!hasStore()) return { items: [], total: 0, page: 1, pages: 1 };
  const search = (document.getElementById("search-input")?.value || "").trim().toLowerCase();
  const status = document.getElementById("status-filter")?.value || "all";
  const sortBy = document.getElementById("sort-filter")?.value || "days_remaining";
  let items = [...dataStore.products];

  if (search) {
    items = items.filter((p) =>
      (p.master_sku || "").toLowerCase().includes(search)
      || (p.nama_produk || "").toLowerCase().includes(search)
      || (p.nama_varian || "").toLowerCase().includes(search)
    );
  }
  if (status !== "all") items = items.filter((p) => p.status === status);

  const sortKeys = {
    days_remaining: (x) => (x.days_remaining === null ? 99999 : x.days_remaining),
    stok: (x) => x.stok_tersedia,
    sales: (x) => -x.penjualan_efektif,
    avg_daily: (x) => -x.avg_daily_sales,
    sku: (x) => x.master_sku,
  };
  const keyFn = sortKeys[sortBy] || sortKeys.days_remaining;
  items.sort((a, b) => {
    const av = keyFn(a);
    const bv = keyFn(b);
    if (typeof av === "string") return av.localeCompare(bv);
    return av - bv;
  });

  const perPage = 50;
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (currentPage > pages) currentPage = pages;
  const start = (currentPage - 1) * perPage;
  return { items: items.slice(start, start + perPage), total, page: currentPage, pages };
}

function renderProductsTable() {
  const data = getFilteredProducts();
  document.getElementById("products-table-body").innerHTML = data.items.map((p) => `
    <tr class="row-${p.status}">
      <td>
        <div style="font-size:13px;font-weight:500;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${p.nama_produk}">${p.nama_produk}</div>
        <div style="font-size:11px;color:var(--text-muted)">${p.nama_varian}</div>
      </td>
      <td style="font-family:monospace;font-size:11px">${p.master_sku}</td>
      <td style="font-weight:600">${formatNumber(p.stok_tersedia)}</td>
      <td>${formatNumber(p.total_penjualan)}</td>
      <td style="font-weight:600;color:var(--accent-light)">${formatNumber(p.penjualan_efektif)}</td>
      <td>${p.avg_daily_sales}</td>
      <td style="font-weight:700" class="days-${p.status}">${formatDays(p.days_remaining)}</td>
      <td><span class="status-badge ${p.status}">${STATUS_LABELS[p.status]}</span></td>
    </tr>`).join("");

  document.getElementById("pagination-info").textContent =
    `Halaman ${data.page} dari ${data.pages} (${formatNumber(data.total)} produk)`;
  document.getElementById("btn-prev").disabled = data.page <= 1;
  document.getElementById("btn-next").disabled = data.page >= data.pages;
}

function renderImportList(logs, targetId) {
  const el = document.getElementById(targetId);
  if (!logs || !logs.length) {
    el.innerHTML = '<div class="loading">Belum ada import</div>';
    return;
  }
  el.innerHTML = logs.map((log) => `
    <div class="import-item">
      <div>
        <div class="import-filename">${log.filename}</div>
        <div class="import-meta">${log.import_type} · ${log.records_count} records</div>
      </div>
      <div class="import-meta">${formatDateTime(log.imported_at)}</div>
    </div>`).join("");
}

function renderFromStore() {
  if (!hasStore()) return false;
  renderSummary(dataStore.summary);
  renderAlerts(dataStore.alerts);
  renderTopSellers(dataStore.top_sellers);
  renderStockChart("chart-stock", dataStore.stock_trend || { labels: [], total_stock: [] }, { hideLegend: true, maxTicks: 6 });
  renderStatusChart("chart-status", dataStore.status_chart || { labels: [], values: [], colors: [] });
  renderProductsTable();
  renderImportList(dataStore.imports || [], "import-list-full");
  updateCacheBadge();
  return true;
}

function updateCacheBadge() {
  const statusEl = document.getElementById("sidebar-status");
  if (!statusEl) return;
  if (hasStore()) {
    const when = dataStore.captured_at ? formatDate(dataStore.captured_at) : "tersimpan";
    statusEl.textContent = preferCache()
      ? `Cache aktif · ${when}`
      : "Auto-import aktif";
  }
}

function renderChartsFromStore() {
  if (!hasStore()) return false;
  renderStockChart("chart-stock-full", dataStore.stock_trend || { labels: [], total_stock: [] }, { pointRadius: 3 });
  renderSalesChart("chart-sales-full", dataStore.sales_trend || { labels: [], units: [] });
  renderStatusChart("chart-status-full", dataStore.status_chart || { labels: [], values: [], colors: [] }, "60%");
  renderTopSellersChart("chart-top-sellers", dataStore.top_sellers_chart || { labels: [], values: [], full_labels: [] });
  renderDepletionChart(dataStore.depletion_chart || { labels: [], values: [] });
  return true;
}

function loadExportPreview() {
  const summary = dataStore?.summary;
  if (!summary) return;
  document.getElementById("export-preview-kpi").innerHTML = [
    ["Total Produk", summary.total_products],
    ["Total Stok", summary.total_stock],
    ["Penjualan Efektif", summary.total_sales],
    ["Kritis", summary.critical_count],
    ["Perhatian", summary.warning_count],
    ["Aman", summary.healthy_count],
  ].map(([label, value]) => `
    <div class="export-preview-item">
      <div class="label">${label}</div>
      <div class="value">${formatNumber(value)}</div>
    </div>`).join("");
}

async function loadAppConfig() {
  try {
    appConfig = await fetchJSON("/api/config");
    const localInfo = document.getElementById("local-import-info");
    if (appConfig.upload_only) {
      if (localInfo) localInfo.classList.add("hidden");
    } else if (localInfo) {
      localInfo.classList.remove("hidden");
    }
    updateCacheBadge();
  } catch {
    document.getElementById("sidebar-status").textContent = "Siap";
  }
}

function navigateTo(section) {
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.section === section);
  });
  document.querySelectorAll(".bottom-nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.section === section);
  });
  document.querySelectorAll("section").forEach((s) => s.classList.add("hidden"));
  document.getElementById(`section-${section}`).classList.remove("hidden");
  closeMobileMenu();

  if (section === "overview") renderFromStore();
  if (section === "imports") renderImportList(dataStore?.imports || [], "import-list-full");
  if (section === "products") renderProductsTable();
  if (section === "charts") {
    if (!renderChartsFromStore()) loadChartsPage();
  }
  if (section === "export") loadExportPreview();
}

function openMobileMenu() {
  document.getElementById("sidebar")?.classList.add("open");
  document.getElementById("sidebar-overlay")?.classList.add("active");
}

function closeMobileMenu() {
  document.getElementById("sidebar")?.classList.remove("open");
  document.getElementById("sidebar-overlay")?.classList.remove("active");
}

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => navigateTo(btn.dataset.section));
});

document.querySelectorAll(".bottom-nav-item").forEach((btn) => {
  btn.addEventListener("click", () => navigateTo(btn.dataset.section));
});

document.getElementById("btn-menu")?.addEventListener("click", openMobileMenu);
document.getElementById("btn-close-menu")?.addEventListener("click", closeMobileMenu);
document.getElementById("sidebar-overlay")?.addEventListener("click", closeMobileMenu);
document.getElementById("btn-upload-mobile")?.addEventListener("click", () => {
  navigateTo("imports");
});

// Navigation (legacy handlers replaced by navigateTo)

async function loadChartsPage() {
  if (preferCache() && renderChartsFromStore()) return;
  try {
    const days = document.getElementById("chart-period").value;
    const [stockData, salesData, statusData, topData, depletionData] = await Promise.all([
      fetchJSON(`/api/trends/stock?days=${days}`),
      fetchJSON(`/api/trends/sales?days=${days}`),
      fetchJSON("/api/charts/status"),
      fetchJSON("/api/charts/top-sellers?limit=15"),
      fetchJSON("/api/charts/stock-depletion?limit=15"),
    ]);
    if (hasStore()) {
      dataStore.stock_trend = stockData;
      dataStore.sales_trend = salesData;
      dataStore.status_chart = statusData;
      dataStore.top_sellers_chart = topData;
      dataStore.depletion_chart = depletionData;
      saveCache(dataStore);
    }
    renderStockChart("chart-stock-full", stockData, { pointRadius: 3 });
    renderSalesChart("chart-sales-full", salesData);
    renderStatusChart("chart-status-full", statusData, "60%");
    renderTopSellersChart("chart-top-sellers", topData);
    renderDepletionChart(depletionData);
  } catch {
    renderChartsFromStore();
  }
}

document.getElementById("chart-period").addEventListener("change", loadChartsPage);

function setupBatchUpload() {
  const stockInput = document.getElementById("batch-stock");
  const salesInput = document.getElementById("batch-sales");

  document.getElementById("btn-pick-stock").addEventListener("click", (e) => {
    e.stopPropagation();
    stockInput.click();
  });
  document.getElementById("btn-pick-sales").addEventListener("click", (e) => {
    e.stopPropagation();
    salesInput.click();
  });
  document.getElementById("zone-stock").addEventListener("click", () => stockInput.click());
  document.getElementById("zone-sales").addEventListener("click", () => salesInput.click());

  stockInput.addEventListener("change", () => {
    const name = stockInput.files[0]?.name || "Belum dipilih";
    document.getElementById("batch-stock-name").textContent = name;
    document.getElementById("zone-stock").classList.toggle("has-file", !!stockInput.files[0]);
  });
  salesInput.addEventListener("change", () => {
    const name = salesInput.files[0]?.name || "Belum dipilih";
    document.getElementById("batch-sales-name").textContent = name;
    document.getElementById("zone-sales").classList.toggle("has-file", !!salesInput.files[0]);
  });

  document.getElementById("btn-batch-upload").addEventListener("click", async () => {
    if (!stockInput.files[0] && !salesInput.files[0]) {
      showToast("Pilih minimal satu file CSV", "error");
      return;
    }
    const formData = new FormData();
    if (stockInput.files[0]) formData.append("stock_file", stockInput.files[0]);
    if (salesInput.files[0]) formData.append("sales_file", salesInput.files[0]);

    try {
      showToast("Mengimport data...");
      const res = await fetch("/api/import/upload-batch", { method: "POST", body: formData });
      const data = await res.json();
      if (data.status === "success") {
        const total = data.results.reduce((s, r) => s + (r.records || 0), 0);
        showToast(`Import berhasil! ${total} records diproses`);
        stockInput.value = "";
        salesInput.value = "";
        document.getElementById("batch-stock-name").textContent = "Belum dipilih";
        document.getElementById("batch-sales-name").textContent = "Belum dipilih";
        document.getElementById("zone-stock").classList.remove("has-file");
        document.getElementById("zone-sales").classList.remove("has-file");
        await afterSuccessfulUpload();
      } else {
        showToast(data.message || "Import gagal", "error");
      }
    } catch {
      showToast("Error saat upload", "error");
    }
  });
}

let searchTimeout;
document.getElementById("search-input").addEventListener("input", () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    currentPage = 1;
    renderProductsTable();
  }, 200);
});
document.getElementById("status-filter").addEventListener("change", () => {
  currentPage = 1;
  renderProductsTable();
});
document.getElementById("sort-filter").addEventListener("change", () => {
  currentPage = 1;
  renderProductsTable();
});
document.getElementById("btn-prev").addEventListener("click", () => {
  if (currentPage > 1) {
    currentPage--;
    renderProductsTable();
  }
});
document.getElementById("btn-next").addEventListener("click", () => {
  currentPage++;
  renderProductsTable();
});

function downloadFile(url, filename) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

document.getElementById("btn-export-dashboard-excel").addEventListener("click", () => {
  showToast("Mengunduh dashboard Excel...");
  downloadFile("/api/export/excel/dashboard", `broguy_dashboard_${Date.now()}.xlsx`);
});
document.getElementById("btn-export-products-excel").addEventListener("click", () => {
  showToast("Mengunduh data produk Excel...");
  downloadFile("/api/export/excel/products", `broguy_produk_${Date.now()}.xlsx`);
});
document.getElementById("btn-export-products-inline").addEventListener("click", () => {
  showToast("Mengunduh data produk Excel...");
  downloadFile("/api/export/excel/products", `broguy_produk_${Date.now()}.xlsx`);
});

async function exportToPDF(elementId, filename) {
  const element = document.getElementById(elementId);
  if (!element) return;
  showToast("Membuat PDF, mohon tunggu...");
  try {
    const canvas = await html2canvas(element, {
      backgroundColor: "#080c14",
      scale: 2,
      useCORS: true,
      logging: false,
    });
    const imgData = canvas.toDataURL("image/png");
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth - 20;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    if (imgHeight <= pageHeight - 20) {
      pdf.addImage(imgData, "PNG", 10, 10, imgWidth, imgHeight);
    } else {
      let remaining = imgHeight;
      let srcY = 0;
      const sliceHeight = ((pageHeight - 20) * canvas.width) / imgWidth;
      while (remaining > 0) {
        const sliceCanvas = document.createElement("canvas");
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = Math.min(sliceHeight, canvas.height - srcY);
        const ctx = sliceCanvas.getContext("2d");
        ctx.drawImage(canvas, 0, srcY, canvas.width, sliceCanvas.height, 0, 0, canvas.width, sliceCanvas.height);
        const sliceData = sliceCanvas.toDataURL("image/png");
        const sliceImgHeight = (sliceCanvas.height * imgWidth) / canvas.width;
        if (srcY > 0) pdf.addPage();
        pdf.addImage(sliceData, "PNG", 10, 10, imgWidth, sliceImgHeight);
        srcY += sliceCanvas.height;
        remaining -= sliceImgHeight;
      }
    }
    pdf.save(filename);
    showToast("PDF berhasil diunduh!");
  } catch {
    showToast("Gagal membuat PDF", "error");
  }
}

document.getElementById("btn-export-dashboard-pdf").addEventListener("click", () => {
  exportToPDF("exportable-overview", `broguy_dashboard_${Date.now()}.pdf`);
});
document.getElementById("btn-export-charts-pdf").addEventListener("click", async () => {
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
  document.querySelector('[data-section="charts"]').classList.add("active");
  document.querySelectorAll("section").forEach((s) => s.classList.add("hidden"));
  document.getElementById("section-charts").classList.remove("hidden");
  renderChartsFromStore();
  await new Promise((r) => setTimeout(r, 400));
  exportToPDF("exportable-charts", `broguy_grafik_${Date.now()}.pdf`);
});

function openUploadModal() {
  document.getElementById("upload-modal").classList.add("active");
}
function closeUploadModal() {
  document.getElementById("upload-modal").classList.remove("active");
  document.getElementById("upload-file").value = "";
}

document.getElementById("btn-upload").addEventListener("click", openUploadModal);
document.getElementById("btn-upload-2").addEventListener("click", openUploadModal);
document.getElementById("btn-cancel-upload").addEventListener("click", closeUploadModal);

async function afterSuccessfulUpload() {
  showToast("Menyimpan snapshot dashboard...");
  const snapshot = await refreshSnapshotFromApi({ force: true });
  if (snapshot && Array.isArray(snapshot.products) && snapshot.products.length > 0) {
    renderFromStore();
    showToast("Dashboard siap. Data tersimpan di cache browser.");
  } else if (hasStore()) {
    renderFromStore();
    showToast("Upload OK. Menampilkan cache sebelumnya.", "error");
  } else {
    showToast("Upload OK, tapi snapshot kosong. Coba upload ulang.", "error");
  }
}

document.getElementById("btn-submit-upload").addEventListener("click", async () => {
  const fileInput = document.getElementById("upload-file");
  const importType = document.getElementById("upload-type").value;
  if (!fileInput.files.length) {
    showToast("Pilih file CSV terlebih dahulu", "error");
    return;
  }
  const formData = new FormData();
  formData.append("file", fileInput.files[0]);
  try {
    const res = await fetch(`/api/import/upload?import_type=${importType}`, {
      method: "POST",
      body: formData,
    });
    const result = await res.json();
    if (result.status === "success") {
      showToast(`${result.message} (${result.records} records)`);
      closeUploadModal();
      await afterSuccessfulUpload();
    } else {
      showToast(result.message || "Import gagal", "error");
    }
  } catch {
    showToast("Error saat upload", "error");
  }
});

document.getElementById("btn-scan").addEventListener("click", async () => {
  if (appConfig.upload_only) {
    showToast("Scan folder tidak tersedia di mode cloud", "error");
    return;
  }
  try {
    const res = await fetch("/api/import/scan", { method: "POST" });
    const data = await res.json();
    showToast(`Scan selesai: ${data.processed} file diproses`);
    await afterSuccessfulUpload();
  } catch {
    showToast("Error saat scan", "error");
  }
});

document.getElementById("btn-refresh").addEventListener("click", async () => {
  if (preferCache() && hasStore()) {
    renderFromStore();
    showToast("Menampilkan data cache. Upload ulang untuk update.");
    return;
  }
  await refreshAll();
});

async function refreshAll() {
  if (preferCache() && hasStore()) {
    renderFromStore();
    return;
  }

  const snapshot = await refreshSnapshotFromApi();
  if (snapshot && Array.isArray(snapshot.products) && snapshot.products.length > 0) {
    saveCache(snapshot);
    renderFromStore();
    return;
  }

  if (hasStore()) {
    renderFromStore();
    return;
  }

  showToast("Belum ada data. Upload CSV stok & penjualan dulu.", "error");
}

async function init() {
  loadCache();
  await loadAppConfig();
  setupBatchUpload();

  if (hasStore()) {
    renderFromStore();
  }

  // Try sync from API, but never wipe cache with empty cloud instance
  const snapshot = await refreshSnapshotFromApi();
  if (snapshot && Array.isArray(snapshot.products) && snapshot.products.length > 0) {
    saveCache(snapshot);
    renderFromStore();
  } else if (!hasStore()) {
    showToast("Belum ada data. Upload CSV untuk mulai.", "error");
  } else {
    renderFromStore();
  }
}

init();

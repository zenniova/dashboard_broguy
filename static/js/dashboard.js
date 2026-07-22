let currentPage = 1;
let productSort = { key: "days_remaining", dir: "asc" };
const charts = {};
let appConfig = { upload_only: false, features: { folder_watch: true, folder_scan: true } };
let dataStore = null;

const CACHE_KEY = "broguy_dashboard_cache_v3";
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

function renderDepletionChart(depletionData, canvasId = "chart-depletion", options = {}) {
  const depletionColors = (depletionData.values || []).map((v) =>
    v <= 7 ? CHART_COLORS.critical : v <= 30 ? CHART_COLORS.warning : CHART_COLORS.success
  );
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const depletionContainer = canvas.parentElement;
  let depletionEmpty = depletionContainer.querySelector(".chart-empty");
  const emptyText = options.emptyText || "Tidak ada produk dengan stok tersisa ≤30 hari";

  if (!(depletionData.labels || []).length) {
    if (!depletionEmpty) {
      depletionEmpty = document.createElement("div");
      depletionEmpty.className = "chart-empty";
      depletionEmpty.textContent = emptyText;
      depletionContainer.appendChild(depletionEmpty);
    }
    depletionEmpty.style.display = "flex";
    canvas.style.display = "none";
    destroyChart(canvasId);
    return;
  }

  if (depletionEmpty) depletionEmpty.style.display = "none";
  canvas.style.display = "block";

  makeChart(canvasId, {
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
              const lines = [` Estimasi: ${item.raw} hari`];
              if (depletionData.min_days) lines.push(` SKU tercepat: ${depletionData.min_days[idx]} hari`);
              if (depletionData.sku_count) lines.push(` Varian: ${depletionData.sku_count[idx]} SKU`);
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
  let items = [...dataStore.products];

  if (search) {
    items = items.filter((p) =>
      (p.master_sku || "").toLowerCase().includes(search)
      || (p.nama_produk || "").toLowerCase().includes(search)
      || (p.nama_varian || "").toLowerCase().includes(search)
      || (p.kategori || "").toLowerCase().includes(search)
    );
  }
  if (status !== "all") items = items.filter((p) => p.status === status);

  const key = productSort.key || "days_remaining";
  const dir = productSort.dir === "desc" ? -1 : 1;
  items.sort((a, b) => {
    let av = a[key];
    let bv = b[key];
    if (key === "days_remaining") {
      av = av === null || av === undefined ? 99999 : av;
      bv = bv === null || bv === undefined ? 99999 : bv;
    }
    if (typeof av === "string" || typeof bv === "string") {
      return String(av || "").localeCompare(String(bv || ""), "id", { sensitivity: "base" }) * dir;
    }
    return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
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
  document.querySelectorAll(".sort-btn").forEach((btn) => {
    const active = btn.dataset.sort === productSort.key && btn.dataset.dir === productSort.dir;
    btn.classList.toggle("active", active);
  });

  document.getElementById("products-table-body").innerHTML = data.items.map((p) => `
    <tr class="row-${p.status}">
      <td>
        <div style="font-size:13px;font-weight:500;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${p.nama_produk}">${p.nama_produk}</div>
        <div style="font-size:11px;color:var(--text-muted)">${p.nama_varian}</div>
      </td>
      <td style="font-size:12px">${p.kategori || "-"}</td>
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
  renderDepletionChart(dataStore.depletion_chart || { labels: [], values: [] }, "chart-depletion");
  renderDepletionChart(
    dataStore.sku_catalog_depletion_chart || { labels: [], values: [] },
    "chart-sku-catalog-depletion",
    { emptyText: "Tidak ada kategori katalog dengan estimasi habis ≤30 hari" }
  );
  renderDepletionChart(
    dataStore.category_depletion_chart || { labels: [], values: [] },
    "chart-category-depletion",
    { emptyText: "Tidak ada Nama Master Produk dengan estimasi habis ≤30 hari" }
  );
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
    const [stockData, salesData, statusData, topData, depletionData, catalogDepletion, categoryDepletion] = await Promise.all([
      fetchJSON(`/api/trends/stock?days=${days}`),
      fetchJSON(`/api/trends/sales?days=${days}`),
      fetchJSON("/api/charts/status"),
      fetchJSON("/api/charts/top-sellers?limit=15"),
      fetchJSON("/api/charts/stock-depletion?limit=15"),
      fetchJSON("/api/charts/sku-catalog-depletion?limit=15"),
      fetchJSON("/api/charts/category-depletion?limit=15"),
    ]);
    if (hasStore()) {
      dataStore.stock_trend = stockData;
      dataStore.sales_trend = salesData;
      dataStore.status_chart = statusData;
      dataStore.top_sellers_chart = topData;
      dataStore.depletion_chart = depletionData;
      dataStore.sku_catalog_depletion_chart = catalogDepletion;
      dataStore.category_depletion_chart = categoryDepletion;
      saveCache(dataStore);
    }
    renderStockChart("chart-stock-full", stockData, { pointRadius: 3 });
    renderSalesChart("chart-sales-full", salesData);
    renderStatusChart("chart-status-full", statusData, "60%");
    renderTopSellersChart("chart-top-sellers", topData);
    renderDepletionChart(depletionData, "chart-depletion");
    renderDepletionChart(catalogDepletion, "chart-sku-catalog-depletion", {
      emptyText: "Tidak ada kategori katalog dengan estimasi habis ≤30 hari",
    });
    renderDepletionChart(categoryDepletion, "chart-category-depletion", {
      emptyText: "Tidak ada Nama Master Produk dengan estimasi habis ≤30 hari",
    });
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

function setupProductSortButtons() {
  document.querySelectorAll(".sort-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      productSort = { key: btn.dataset.sort, dir: btn.dataset.dir };
      currentPage = 1;
      renderProductsTable();
    });
  });
}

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

function getJsPdf() {
  if (window.jspdf?.jsPDF) return window.jspdf.jsPDF;
  if (window.jsPDF) return window.jsPDF;
  return null;
}

function addPdfWrappedText(pdf, text, x, y, maxWidth, lineHeight = 5) {
  const lines = pdf.splitTextToSize(String(text || "-"), maxWidth);
  pdf.text(lines, x, y);
  return y + lines.length * lineHeight;
}

function ensurePdfPage(pdf, y, needed = 20) {
  const pageHeight = pdf.internal.pageSize.getHeight();
  if (y + needed > pageHeight - 12) {
    pdf.addPage();
    return 16;
  }
  return y;
}

async function exportDashboardPdf(filename) {
  const JsPDF = getJsPdf();
  if (!JsPDF) {
    showToast("Library PDF belum siap. Refresh halaman lalu coba lagi.", "error");
    return;
  }
  if (!hasStore()) {
    showToast("Belum ada data untuk diexport. Upload dulu.", "error");
    return;
  }

  showToast("Membuat PDF dashboard...");
  try {
    const pdf = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const summary = dataStore.summary || {};
    let y = 16;

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.text("Broguy Stock & Sales Dashboard", 14, y);
    y += 8;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(`Tanggal export: ${new Date().toLocaleString("id-ID")}`, 14, y);
    y += 6;
    if (summary.latest_report_date) {
      pdf.text(`Data penjualan terakhir: ${formatDate(summary.latest_report_date)}`, 14, y);
      y += 8;
    } else {
      y += 4;
    }

    const metrics = [
      ["Total Produk", summary.total_products],
      ["Total Stok", summary.total_stock],
      ["Penjualan Efektif", summary.total_sales],
      ["Kritis (<=7 hari)", summary.critical_count],
      ["Perhatian (<=30 hari)", summary.warning_count],
      ["Aman", summary.healthy_count],
    ];

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text("Ringkasan KPI", 14, y);
    y += 7;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    metrics.forEach(([label, value]) => {
      y = ensurePdfPage(pdf, y, 8);
      pdf.text(`${label}: ${formatNumber(value || 0)}`, 16, y);
      y += 6;
    });

    y += 4;
    y = ensurePdfPage(pdf, y, 20);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text("Stok Segera Habis", 14, y);
    y += 7;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    const alerts = (dataStore.alerts || []).slice(0, 15);
    if (!alerts.length) {
      pdf.text("Tidak ada alert stok rendah.", 16, y);
      y += 6;
    } else {
      alerts.forEach((a) => {
        y = ensurePdfPage(pdf, y, 10);
        y = addPdfWrappedText(
          pdf,
          `${a.master_sku} | ${a.nama_produk} | Stok ${a.stok_tersedia} | ${formatDays(a.days_remaining)}`,
          16,
          y,
          pageWidth - 30,
          4.5
        );
        y += 1.5;
      });
    }

    y += 4;
    y = ensurePdfPage(pdf, y, 20);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text("Top Penjualan", 14, y);
    y += 7;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    (dataStore.top_sellers || []).slice(0, 10).forEach((s, i) => {
      y = ensurePdfPage(pdf, y, 10);
      y = addPdfWrappedText(
        pdf,
        `#${i + 1} ${s.nama_produk} | ${s.master_sku} | Efektif ${s.penjualan_efektif} | Avg ${s.avg_daily_sales}/hari`,
        16,
        y,
        pageWidth - 30,
        4.5
      );
      y += 1.5;
    });

    // Optional chart images if available
    const chartIds = ["chart-stock", "chart-status"];
    for (const id of chartIds) {
      if (!charts[id]) continue;
      try {
        const img = charts[id].toBase64Image("image/png", 1);
        y = ensurePdfPage(pdf, y, 70);
        pdf.addImage(img, "PNG", 14, y, pageWidth - 28, 55);
        y += 60;
      } catch {
        // ignore chart image failure
      }
    }

    pdf.save(filename);
    showToast("PDF dashboard berhasil diunduh!");
  } catch (err) {
    console.error(err);
    showToast("Gagal membuat PDF dashboard", "error");
  }
}

async function exportChartsPdf(filename) {
  const JsPDF = getJsPdf();
  if (!JsPDF) {
    showToast("Library PDF belum siap. Refresh halaman lalu coba lagi.", "error");
    return;
  }
  if (!hasStore()) {
    showToast("Belum ada data untuk diexport. Upload dulu.", "error");
    return;
  }

  showToast("Menyiapkan grafik untuk PDF...");
  navigateTo("charts");
  renderChartsFromStore();
  await new Promise((r) => setTimeout(r, 700));

  try {
    const pdf = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    let first = true;

    const chartList = [
      ["chart-stock-full", "Trend Total Stok"],
      ["chart-sales-full", "Trend Penjualan Efektif"],
      ["chart-status-full", "Distribusi Status"],
      ["chart-top-sellers", "Top 15 Produk Terlaris"],
      ["chart-depletion", "Estimasi Stok Habis per SKU"],
      ["chart-sku-catalog-depletion", "Estimasi Stok Habis per Kategori Katalog"],
      ["chart-category-depletion", "Estimasi Stok Habis per Nama Master Produk"],
    ];

    let added = 0;
    for (const [id, title] of chartList) {
      if (!charts[id]) continue;
      try {
        const img = charts[id].toBase64Image("image/png", 1);
        if (!first) pdf.addPage();
        first = false;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(14);
        pdf.text(title, 14, 14);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.text(`Diexport: ${new Date().toLocaleString("id-ID")}`, 14, 20);
        const imgWidth = pageWidth - 28;
        const imgHeight = Math.min(pageHeight - 30, 150);
        pdf.addImage(img, "PNG", 14, 26, imgWidth, imgHeight);
        added += 1;
      } catch (err) {
        console.warn("Skip chart PDF", id, err);
      }
    }

    if (!added) {
      // Fallback text report if charts cannot be captured
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(14);
      pdf.text("Grafik & Analitik (Ringkasan Teks)", 14, 16);
      let y = 28;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      const cat = dataStore.category_depletion_chart || {};
      pdf.text("Kategori berisiko (<=30 hari):", 14, y);
      y += 7;
      (cat.full_labels || []).slice(0, 20).forEach((name, i) => {
        const days = (cat.values || [])[i];
        const skus = (cat.sku_count || [])[i];
        const line = `${i + 1}. ${name} | ${days} hari | ${skus || 0} SKU`;
        const lines = pdf.splitTextToSize(line, pageWidth - 28);
        if (y + lines.length * 5 > pageHeight - 12) {
          pdf.addPage();
          y = 16;
        }
        pdf.text(lines, 14, y);
        y += lines.length * 5 + 1;
      });
    }

    pdf.save(filename);
    showToast("PDF grafik berhasil diunduh!");
  } catch (err) {
    console.error(err);
    showToast("Gagal membuat PDF grafik", "error");
  }
}

document.getElementById("btn-export-dashboard-pdf").addEventListener("click", () => {
  exportDashboardPdf(`broguy_dashboard_${Date.now()}.pdf`);
});
document.getElementById("btn-export-charts-pdf").addEventListener("click", () => {
  exportChartsPdf(`broguy_grafik_${Date.now()}.pdf`);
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
  setupProductSortButtons();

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

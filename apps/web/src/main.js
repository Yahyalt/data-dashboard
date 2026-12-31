import "bootstrap/dist/css/bootstrap.min.css";
import "./style.css";
import * as echarts from "echarts/core";
import { BarChart, PieChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";
import { api, ApiError } from "./api.js";
import {
  canChangeStatus,
  canCreateReport,
  canEditReport,
  escapeHtml,
  formatDate,
  formatDateTime,
  fromDateTimeLocal,
  initials,
  monthLabel,
  roleLabel,
  severityLabel,
  statusLabel,
  toDateTimeLocal,
} from "./lib/format.js";

echarts.use([
  BarChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  LabelLayout,
  CanvasRenderer,
]);

const app = document.getElementById("app");
const toasts = document.getElementById("toasts");

const DEMO_ACCOUNTS = [
  { email: "worker@hse.local", role: "Worker", description: "Submit and track your own reports" },
  { email: "hse@hse.local", role: "HSE", description: "Triage reports and manage corrective actions" },
  { email: "manager@hse.local", role: "Manager", description: "Monitor all reports and safety trends" },
];

const STATUS_COLORS = {
  submitted: "#3b82f6",
  in_review: "#f59e0b",
  action_required: "#f97316",
  closed: "#10b981",
  rejected: "#ef4444",
};

const TEMUAN_COLORS = {
  "Unsafe Action": "#ef4444",
  "Unsafe Condition": "#f59e0b",
  "Near Miss": "#8b5cf6",
  Other: "#64748b",
};

const ICON_PATHS = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  reports:
    '<path d="M9 5h9a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3z"/><path d="M9 3h6v4H9z"/><path d="M8 12h8M8 16h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  logout:
    '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  chevronRight: '<path d="M9 18l6-6-6-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert:
    '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.8 3h15.6a2 2 0 0 0 1.8-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  shield:
    '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.9 7.5 10 4.4-1.1 7.5-5.4 7.5-10V6L12 3z"/><path d="m8.8 12.2 2.2 2.2 4.2-4.4"/>',
};

const DEFAULT_DASHBOARD_FILTERS = { division: "", temuan: "", lokasi_kerja: "" };
const DEFAULT_REPORT_FILTERS = {
  q: "",
  status: "",
  temuan: "",
  division: "",
  lokasi_kerja: "",
};

const state = {
  user: null,
  meta: null,
  dashboardFilters: { ...DEFAULT_DASHBOARD_FILTERS },
  reportFilters: { ...DEFAULT_REPORT_FILTERS },
  sidebarOpen: false,
};

let charts = [];
let renderSequence = 0;
let loggingOut = false;

/* -------------------------------------------------------------------------- */
/* Small UI helpers                                                           */
/* -------------------------------------------------------------------------- */

function icon(name, size = 20) {
  return `<svg class="icon" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
}

function brandMark() {
  return `<span class="brand-mark">${icon("shield", 24)}</span>`;
}

function statusBadge(status) {
  return `<span class="badge-status status-${escapeHtml(status)}">${escapeHtml(statusLabel(status))}</span>`;
}

function severityBadge(severity) {
  const key = String(severity || "").toLowerCase();
  return `<span class="badge-severity severity-${escapeHtml(key)}"><span class="severity-dot"></span>${escapeHtml(severityLabel(severity))}</span>`;
}

function roleChip(role) {
  return `<span class="role-chip role-${escapeHtml(role)}">${escapeHtml(roleLabel(role))}</span>`;
}

function options(values, selected, { placeholder, labelFor } = {}) {
  const items = [];
  if (placeholder !== undefined) {
    items.push(`<option value="">${escapeHtml(placeholder)}</option>`);
  }
  for (const value of values) {
    const label = labelFor ? labelFor(value) : value;
    items.push(
      `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`
    );
  }
  return items.join("");
}

function queryString(values) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== "" && value !== undefined && value !== null) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function setBusy(button, busy, busyText) {
  if (!button) return;
  if (busy) {
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${escapeHtml(busyText)}</span>`;
  } else {
    button.disabled = false;
    if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
  }
}

function showToast(message, tone = "success") {
  const toast = document.createElement("div");
  toast.className = `toast-item toast-${tone}`;
  toast.setAttribute("role", "status");
  toast.innerHTML = `${icon(tone === "danger" ? "alert" : "check", 18)}<span>${escapeHtml(message)}</span>`;
  toasts.append(toast);
  window.setTimeout(() => {
    toast.classList.add("leaving");
    window.setTimeout(() => toast.remove(), 220);
  }, 3400);
}

function loadingBlock(text = "Loading…") {
  return `<div class="loading-state"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${escapeHtml(text)}</span></div>`;
}

function errorBlock(message, href = "/dashboard", label = "Back to dashboard") {
  return `
    <div class="panel error-state">
      <div class="error-icon">${icon("alert", 28)}</div>
      <h2>Something went wrong</h2>
      <p>${escapeHtml(message)}</p>
      <a class="btn btn-brand" href="#${href}">${escapeHtml(label)}</a>
    </div>`;
}

function showFormError(element, message) {
  if (!element) return;
  element.textContent = message;
  element.classList.remove("d-none");
  element.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function hideFormError(element) {
  if (!element) return;
  element.textContent = "";
  element.classList.add("d-none");
}

function disposeCharts() {
  for (const chart of charts) {
    chart.dispose();
  }
  charts = [];
}

function handleAuthExpired() {
  state.user = null;
  state.meta = null;
  disposeCharts();
  renderLogin("Your session expired. Please sign in again.");
  return true;
}

function isAuthError(error) {
  return error instanceof ApiError && error.status === 401;
}

function navigate(path) {
  const target = `#${path}`;
  if (window.location.hash === target) {
    renderRoute();
  } else {
    window.location.hash = target;
  }
}

/* -------------------------------------------------------------------------- */
/* Login                                                                      */
/* -------------------------------------------------------------------------- */

function renderLogin(notice = "") {
  disposeCharts();
  state.sidebarOpen = false;
  document.title = "Sign in · HSE Report";

  app.innerHTML = `
    <div class="login-page">
      <section class="login-hero">
        <a class="brand brand-light" href="#/dashboard" aria-label="HSE Report home">
          ${brandMark()}
          <span class="brand-text"><strong>HSE Report</strong><span>Incident reporting</span></span>
        </a>
        <div class="hero-copy">
          <span class="hero-kicker">Health · Safety · Environment</span>
          <h1>Report hazards.<br />Close the loop.</h1>
          <p>One simple place for workers, HSE teams, and managers to report unsafe findings and track corrective actions through to closure.</p>
          <ul class="hero-points">
            <li><span class="hero-check">${icon("check", 15)}</span> Fast reporting from any device</li>
            <li><span class="hero-check">${icon("check", 15)}</span> Clear HSE triage and status workflow</li>
            <li><span class="hero-check">${icon("check", 15)}</span> Live dashboard by Temuan, Lokasi kerja, and Division</li>
          </ul>
        </div>
        <p class="hero-foot">Demo workspace · data is stored in local SQLite</p>
      </section>

      <section class="login-panel">
        <div class="login-card">
          <div class="login-mobile-brand">
            ${brandMark()}
            <span class="brand-text"><strong>HSE Report</strong><span>Incident reporting</span></span>
          </div>
          <h2>Sign in</h2>
          <p class="login-subtitle">Use a demo account to explore each role.</p>
          <div id="loginNotice" class="alert alert-warning ${notice ? "" : "d-none"}" role="status">${escapeHtml(notice)}</div>
          <form id="loginForm" class="login-form">
            <div id="loginError" class="alert alert-danger d-none" role="alert"></div>
            <div class="mb-3">
              <label class="form-label" for="loginEmail">Email</label>
              <input class="form-control form-control-lg" id="loginEmail" name="email" type="email" autocomplete="username" placeholder="name@hse.local" required />
            </div>
            <div class="mb-4">
              <label class="form-label" for="loginPassword">Password</label>
              <input class="form-control form-control-lg" id="loginPassword" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required />
            </div>
            <button class="btn btn-brand btn-lg w-100" type="submit">Sign in</button>
          </form>

          <div class="demo-accounts">
            <div class="demo-heading">
              <span>Demo accounts</span>
              <span class="demo-password">password <code>demo1234</code></span>
            </div>
            ${DEMO_ACCOUNTS.map(
              (account) => `
                <button class="demo-account" type="button" data-action="demo-login" data-email="${escapeHtml(account.email)}">
                  <span class="demo-avatar">${icon("user", 17)}</span>
                  <span class="demo-copy">
                    <strong>${escapeHtml(account.role)}</strong>
                    <small>${escapeHtml(account.description)}</small>
                    <span class="demo-email">${escapeHtml(account.email)}</span>
                  </span>
                  <span class="demo-go">${icon("chevronRight", 18)}</span>
                </button>`
            ).join("")}
          </div>
        </div>
      </section>
    </div>`;

  const form = document.getElementById("loginForm");
  const errorBox = document.getElementById("loginError");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideFormError(errorBox);
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) {
      showFormError(errorBox, "Enter your email and password.");
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, "Signing in…");
    try {
      const { user } = await api("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      state.user = user;
      state.meta = await api("/meta");
      state.dashboardFilters = { ...DEFAULT_DASHBOARD_FILTERS };
      state.reportFilters = { ...DEFAULT_REPORT_FILTERS };
      if (!window.location.hash || window.location.hash === "#/login") {
        window.history.replaceState(null, "", "#/dashboard");
      }
      renderRoute();
    } catch (error) {
      setBusy(button, false, "Sign in");
      showFormError(errorBox, error.message || "Unable to sign in.");
    }
  });
}

async function handleLogout() {
  if (loggingOut) return;
  loggingOut = true;
  try {
    await api("/auth/logout", { method: "POST" });
  } catch {
    // The local session is cleared even if the server is unreachable.
  } finally {
    loggingOut = false;
    state.user = null;
    state.meta = null;
    state.sidebarOpen = false;
    state.dashboardFilters = { ...DEFAULT_DASHBOARD_FILTERS };
    state.reportFilters = { ...DEFAULT_REPORT_FILTERS };
    disposeCharts();
    window.history.replaceState(null, "", window.location.pathname);
    renderLogin("You have been signed out.");
  }
}

/* -------------------------------------------------------------------------- */
/* App shell                                                                  */
/* -------------------------------------------------------------------------- */

function navLink(path, label, iconName, active) {
  return `<a class="side-link${active ? " active" : ""}" href="#${path}" data-action="close-sidebar"${active ? ' aria-current="page"' : ""}>${icon(iconName, 19)}<span>${escapeHtml(label)}</span></a>`;
}

function renderShell({ active, title, subtitle = "", content }) {
  const user = state.user;
  const canCreate = canCreateReport(user);
  document.title = `${title} · HSE Report`;

  app.innerHTML = `
    <div class="hse-shell">
      <div class="sidebar-backdrop" data-action="close-sidebar"></div>
      <aside class="hse-sidebar" aria-label="Sidebar">
        <a class="brand brand-light sidebar-brand" href="#/dashboard" data-action="close-sidebar">
          ${brandMark()}
          <span class="brand-text"><strong>HSE Report</strong><span>Incident reporting</span></span>
        </a>
        <nav class="side-nav" aria-label="Main navigation">
          <span class="side-label">Workspace</span>
          ${navLink("/dashboard", "Dashboard", "dashboard", active === "dashboard")}
          ${navLink("/reports", "Reports", "reports", active === "reports")}
          ${canCreate ? navLink("/reports/new", "New report", "plus", active === "new") : ""}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            <span class="avatar">${escapeHtml(initials(user.name))}</span>
            <div class="sidebar-user-copy">
              <strong>${escapeHtml(user.name)}</strong>
              <span>${escapeHtml(user.email)}</span>
            </div>
          </div>
          <div class="sidebar-user-meta">
            ${roleChip(user.role)}
            <button class="side-logout" type="button" data-action="logout">${icon("logout", 17)}<span>Sign out</span></button>
          </div>
        </div>
      </aside>

      <div class="hse-main">
        <header class="hse-topbar">
          <button class="icon-btn topbar-menu" type="button" data-action="open-sidebar" aria-label="Open navigation">${icon("menu", 22)}</button>
          <div class="topbar-title">
            <h1>${escapeHtml(title)}</h1>
            ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}
          </div>
          <div class="topbar-user">
            <div class="topbar-identity">
              <span class="avatar avatar-sm">${escapeHtml(initials(user.name))}</span>
              <div>
                <strong>${escapeHtml(user.name)}</strong>
                <span>${escapeHtml(roleLabel(user.role))}</span>
              </div>
            </div>
            <button class="icon-btn" type="button" data-action="logout" aria-label="Sign out" title="Sign out">${icon("logout", 19)}</button>
          </div>
        </header>
        <main id="view" class="hse-view">${content}</main>
      </div>

      <nav class="mobile-nav" aria-label="Mobile navigation">
        ${navLink("/dashboard", "Dashboard", "dashboard", active === "dashboard")}
        ${navLink("/reports", "Reports", "reports", active === "reports")}
        ${canCreate ? navLink("/reports/new", "New", "plus", active === "new") : ""}
      </nav>
    </div>`;
}

function setView(html) {
  const view = document.getElementById("view");
  if (view) view.innerHTML = html;
}

function setHeader(title, subtitle = "") {
  const titleEl = document.querySelector(".topbar-title h1");
  const subtitleEl = document.querySelector(".topbar-title p");
  if (titleEl) titleEl.textContent = title;
  if (subtitleEl) subtitleEl.textContent = subtitle;
  document.title = `${title} · HSE Report`;
}

function updateSidebarClasses() {
  const sidebar = document.querySelector(".hse-sidebar");
  const backdrop = document.querySelector(".sidebar-backdrop");
  if (sidebar) sidebar.classList.toggle("open", state.sidebarOpen);
  if (backdrop) backdrop.classList.toggle("show", state.sidebarOpen);
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                  */
/* -------------------------------------------------------------------------- */

function scopeCopy() {
  if (state.user.role === "worker") return "Showing only your reports.";
  if (state.user.role === "hse") return "Showing all reports across the site.";
  return "Read-only overview of all reports across the site.";
}

function dashboardScopeSentence() {
  if (state.user.role === "worker") return "A snapshot of the reports you have submitted.";
  if (state.user.role === "hse") return "Site-wide safety performance and open items needing attention.";
  return "Read-only site-wide safety performance and open items.";
}

function hasDashboardFilters() {
  return Object.values(state.dashboardFilters).some(Boolean);
}

function dashboardHtml(dashboard) {
  const canCreate = canCreateReport(state.user);
  const hasFilters = hasDashboardFilters();
  const filters = state.dashboardFilters;
  const emptyMessage = hasFilters
    ? "No reports match the selected dashboard filters."
    : state.user.role === "worker"
      ? "You have not submitted any reports yet. Use New report to record a hazard or incident."
      : "No incident reports have been recorded yet.";

  const kpis = `
    <section class="kpi-grid" aria-label="Summary">
      <article class="kpi-card">
        <span class="kpi-icon kpi-slate">${icon("reports", 22)}</span>
        <div><span class="kpi-label">Total reports</span><strong>${dashboard.totals.total}</strong></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-icon kpi-blue">${icon("alert", 22)}</span>
        <div><span class="kpi-label">Open</span><strong>${dashboard.totals.open}</strong></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-icon kpi-green">${icon("check", 22)}</span>
        <div><span class="kpi-label">Closed</span><strong>${dashboard.totals.closed}</strong></div>
      </article>
      <article class="kpi-card" title="Open reports with High or Critical severity">
        <span class="kpi-icon kpi-red">${icon("shield", 22)}</span>
        <div><span class="kpi-label">High-risk open</span><strong>${dashboard.totals.highRisk}</strong></div>
      </article>
    </section>`;

  const filterBar = `
    <form id="dashboardFilterForm" class="panel filter-bar" aria-label="Dashboard filters">
      <div class="filter-field">
        <label for="dashDivision">Division</label>
        <select id="dashDivision" name="division" class="form-select">${options(state.meta.division, filters.division, { placeholder: "All divisions" })}</select>
      </div>
      <div class="filter-field">
        <label for="dashTemuan">Temuan</label>
        <select id="dashTemuan" name="temuan" class="form-select">${options(state.meta.temuan, filters.temuan, { placeholder: "All Temuan" })}</select>
      </div>
      <div class="filter-field">
        <label for="dashLokasi">Lokasi kerja</label>
        <select id="dashLokasi" name="lokasi_kerja" class="form-select">${options(state.meta.lokasi_kerja, filters.lokasi_kerja, { placeholder: "All locations" })}</select>
      </div>
      <div class="filter-actions">
        <button class="btn btn-brand" type="submit">Apply filters</button>
        <button class="btn btn-light js-reset-dashboard" type="button"${hasFilters ? "" : " disabled"}>Clear</button>
      </div>
    </form>`;

  if (dashboard.totals.total === 0) {
    return `
      <div class="page-heading">
        <div><span class="eyebrow">Overview</span><h2>Safety overview</h2><p>${escapeHtml(dashboardScopeSentence())}</p></div>
        ${canCreate ? `<a class="btn btn-brand" href="#/reports/new">${icon("plus", 18)} New report</a>` : ""}
      </div>
      ${filterBar}
      ${kpis}
      <section class="panel empty-state">
        <span class="empty-icon">${icon("dashboard", 30)}</span>
        <h3>${hasFilters ? "No matching reports" : "No reports yet"}</h3>
        <p>${escapeHtml(emptyMessage)}</p>
        ${hasFilters ? '<button class="btn btn-brand js-reset-dashboard" type="button">Clear filters</button>' : canCreate ? '<a class="btn btn-brand" href="#/reports/new">Create a report</a>' : ""}
      </section>`;
  }

  const recentRows = dashboard.recent
    .map(
      (report) => `
        <tr>
          <td>
            <a class="table-title" href="#/reports/${report.id}">${escapeHtml(report.judul)}</a>
            <span class="table-sub">${escapeHtml(report.report_no)} · ${escapeHtml(report.reporter_name)}</span>
          </td>
          <td>${escapeHtml(report.temuan)}</td>
          <td class="d-none d-xl-table-cell">${escapeHtml(report.lokasi_kerja)}</td>
          <td class="d-none d-xl-table-cell">${escapeHtml(report.division)}</td>
          <td>${severityBadge(report.severity)}</td>
          <td>${statusBadge(report.status)}</td>
          <td class="text-nowrap">${escapeHtml(formatDateTime(report.incident_at))}</td>
        </tr>`
    )
    .join("");

  return `
    <div class="page-heading">
      <div><span class="eyebrow">Overview</span><h2>Safety overview</h2><p>${escapeHtml(dashboardScopeSentence())}</p></div>
      ${canCreate ? `<a class="btn btn-brand" href="#/reports/new">${icon("plus", 18)} New report</a>` : ""}
    </div>
    ${filterBar}
    ${kpis}
    <section class="chart-grid" aria-label="Charts">
      <article class="panel chart-panel chart-wide">
        <header class="panel-heading"><h3>Reports per month</h3><span>By incident date</span></header>
        <div id="monthChart" class="chart chart-lg" role="img" aria-label="Bar chart of reports per month"></div>
      </article>
      <article class="panel chart-panel">
        <header class="panel-heading"><h3>Status</h3><span>Workflow distribution</span></header>
        <div id="statusChart" class="chart" role="img" aria-label="Donut chart of reports by status"></div>
      </article>
      <article class="panel chart-panel">
        <header class="panel-heading"><h3>Temuan</h3><span>Finding types</span></header>
        <div id="temuanChart" class="chart" role="img" aria-label="Donut chart of reports by Temuan"></div>
      </article>
      <article class="panel chart-panel">
        <header class="panel-heading"><h3>Lokasi kerja</h3><span>Work locations</span></header>
        <div id="lokasiChart" class="chart" role="img" aria-label="Bar chart of reports by Lokasi kerja"></div>
      </article>
      <article class="panel chart-panel">
        <header class="panel-heading"><h3>Division</h3><span>Reporting divisions</span></header>
        <div id="divisionChart" class="chart" role="img" aria-label="Bar chart of reports by Division"></div>
      </article>
    </section>
    <section class="panel recent-panel">
      <header class="panel-heading">
        <div><h3>Recent reports</h3><span>Latest submissions in scope</span></div>
        <a class="text-link" href="#/reports">View all ${icon("chevronRight", 15)}</a>
      </header>
      <div class="table-responsive">
        <table class="table reports-table align-middle mb-0">
          <thead>
            <tr><th>Report</th><th>Temuan</th><th class="d-none d-xl-table-cell">Lokasi kerja</th><th class="d-none d-xl-table-cell">Division</th><th>Severity</th><th>Status</th><th>Incident date</th></tr>
          </thead>
          <tbody>${recentRows}</tbody>
        </table>
      </div>
    </section>`;
}

function addChart(id, option) {
  const element = document.getElementById(id);
  if (!element) return;
  const chart = echarts.init(element);
  chart.setOption({ textStyle: { fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif" }, ...option });
  charts.push(chart);
}

function donutOption(entries, colors) {
  const data = entries
    .filter((entry) => entry.value > 0)
    .map((entry) => ({
      name: entry.label || entry.name,
      value: entry.value,
      itemStyle: { color: colors[entry.name] || "#64748b" },
    }));
  return {
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
    legend: {
      bottom: 0,
      left: "center",
      icon: "circle",
      itemWidth: 9,
      itemHeight: 9,
      itemGap: 14,
      textStyle: { color: "#475569", fontSize: 12 },
    },
    series: [
      {
        type: "pie",
        radius: ["46%", "70%"],
        center: ["50%", "43%"],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: "#ffffff", borderWidth: 2, borderRadius: 4 },
        label: { show: true, formatter: "{c}", color: "#334155", fontWeight: 600 },
        labelLine: { length: 8, length2: 6 },
        data,
      },
    ],
  };
}

function horizontalBarOption(entries, color) {
  const data = entries.filter((entry) => entry.value > 0);
  return {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params) => {
        const item = params[0];
        return `${escapeHtml(item.name)}: <strong>${item.value}</strong>`;
      },
    },
    grid: { left: 8, right: 36, top: 8, bottom: 4, containLabel: true },
    xAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#e2e8f0" } },
      axisLabel: { color: "#64748b" },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: data.map((entry) => entry.name),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: "#475569", fontSize: 12 },
    },
    series: [
      {
        type: "bar",
        data: data.map((entry) => entry.value),
        barMaxWidth: 22,
        itemStyle: { color, borderRadius: [0, 6, 6, 0] },
        label: { show: true, position: "right", color: "#334155", fontWeight: 600 },
      },
    ],
  };
}

function mountDashboardCharts(dashboard) {
  addChart("monthChart", {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params) => {
        const item = params[0];
        return `${escapeHtml(item.axisValue)}: <strong>${item.value}</strong> report${item.value === 1 ? "" : "s"}`;
      },
    },
    grid: { left: 8, right: 16, top: 30, bottom: 4, containLabel: true },
    xAxis: {
      type: "category",
      data: dashboard.byMonth.map((entry) => monthLabel(entry.month)),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "#cbd5e1" } },
      axisLabel: { color: "#64748b", interval: 0, rotate: dashboard.byMonth.length > 8 ? 30 : 0 },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#e2e8f0" } },
      axisLabel: { color: "#64748b" },
    },
    series: [
      {
        type: "bar",
        data: dashboard.byMonth.map((entry) => entry.count),
        barMaxWidth: 44,
        itemStyle: { color: "#0f766e", borderRadius: [6, 6, 0, 0] },
        label: { show: true, position: "top", color: "#334155", fontWeight: 600 },
      },
    ],
  });
  addChart("statusChart", donutOption(dashboard.byStatus, STATUS_COLORS));
  addChart("temuanChart", donutOption(dashboard.byTemuan, TEMUAN_COLORS));
  addChart("lokasiChart", horizontalBarOption(dashboard.byLokasiKerja, "#0f766e"));
  addChart("divisionChart", horizontalBarOption(dashboard.byDivision, "#2563eb"));
}

function bindDashboardEvents() {
  const form = document.getElementById("dashboardFilterForm");
  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      state.dashboardFilters = {
        division: String(data.get("division") || ""),
        temuan: String(data.get("temuan") || ""),
        lokasi_kerja: String(data.get("lokasi_kerja") || ""),
      };
      renderRoute();
    });
  }
  document.querySelectorAll(".js-reset-dashboard").forEach((button) => {
    button.addEventListener("click", () => {
      state.dashboardFilters = { ...DEFAULT_DASHBOARD_FILTERS };
      renderRoute();
    });
  });
}

async function renderDashboard(seq) {
  renderShell({
    active: "dashboard",
    title: "Dashboard",
    subtitle: scopeCopy(),
    content: loadingBlock("Loading dashboard…"),
  });

  let dashboard;
  try {
    const query = queryString(state.dashboardFilters);
    const data = await api(`/dashboard${query}`);
    dashboard = data.dashboard;
  } catch (error) {
    if (isAuthError(error)) {
      handleAuthExpired();
      return;
    }
    if (seq !== renderSequence) return;
    setView(errorBlock(error.message || "Unable to load the dashboard."));
    return;
  }
  if (seq !== renderSequence) return;

  setView(dashboardHtml(dashboard));
  bindDashboardEvents();
  if (dashboard.totals.total > 0) mountDashboardCharts(dashboard);
}

/* -------------------------------------------------------------------------- */
/* Reports list                                                               */
/* -------------------------------------------------------------------------- */

function reportCard(report) {
  return `
    <a class="report-card" href="#/reports/${report.id}">
      <div class="report-card-main">
        <div class="report-card-top">
          <span class="report-no">${escapeHtml(report.report_no)}</span>
          ${statusBadge(report.status)}
        </div>
        <h3>${escapeHtml(report.judul)}</h3>
        <div class="report-meta">
          <span class="meta-chip"><b>Temuan</b>${escapeHtml(report.temuan)}</span>
          <span class="meta-chip"><b>Lokasi kerja</b>${escapeHtml(report.lokasi_kerja)}</span>
          <span class="meta-chip"><b>Division</b>${escapeHtml(report.division)}</span>
        </div>
        <div class="report-card-foot">
          <span>${icon("user", 14)} ${escapeHtml(report.reporter_name)}</span>
          <span>${escapeHtml(formatDateTime(report.incident_at))}</span>
          ${severityBadge(report.severity)}
        </div>
      </div>
      <span class="report-card-arrow">${icon("chevronRight", 20)}</span>
    </a>`;
}

function reportsHtml(reports) {
  const filters = state.reportFilters;
  const hasFilters = Object.values(filters).some(Boolean);
  const canCreate = canCreateReport(state.user);
  return `
    <div class="page-heading">
      <div>
        <span class="eyebrow">Reports</span>
        <h2>Incident reports</h2>
        <p>${reports.length} report${reports.length === 1 ? "" : "s"} · ${escapeHtml(scopeCopy())}</p>
      </div>
      ${canCreate ? `<a class="btn btn-brand" href="#/reports/new">${icon("plus", 18)} New report</a>` : ""}
    </div>

    <form id="reportFilterForm" class="panel filter-bar report-filter-bar" aria-label="Report filters">
      <div class="filter-field filter-search">
        <label for="filterQ">Search</label>
        <div class="input-icon-wrap">
          ${icon("search", 17)}
          <input id="filterQ" name="q" type="search" class="form-control" maxlength="100" placeholder="Title, description, report no., reporter" value="${escapeHtml(filters.q)}" />
        </div>
      </div>
      <div class="filter-field">
        <label for="filterStatus">Status</label>
        <select id="filterStatus" name="status" class="form-select">
          ${options(state.meta.statuses.map((s) => s.value), filters.status, { placeholder: "All statuses", labelFor: statusLabel })}
        </select>
      </div>
      <div class="filter-field">
        <label for="filterTemuan">Temuan</label>
        <select id="filterTemuan" name="temuan" class="form-select">${options(state.meta.temuan, filters.temuan, { placeholder: "All Temuan" })}</select>
      </div>
      <div class="filter-field">
        <label for="filterDivision">Division</label>
        <select id="filterDivision" name="division" class="form-select">${options(state.meta.division, filters.division, { placeholder: "All divisions" })}</select>
      </div>
      <div class="filter-field">
        <label for="filterLokasi">Lokasi kerja</label>
        <select id="filterLokasi" name="lokasi_kerja" class="form-select">${options(state.meta.lokasi_kerja, filters.lokasi_kerja, { placeholder: "All locations" })}</select>
      </div>
      <div class="filter-actions">
        <button class="btn btn-brand" type="submit">Filter</button>
        <button class="btn btn-light js-reset-reports" type="button"${hasFilters ? "" : " disabled"}>Clear</button>
      </div>
    </form>

    ${
      reports.length > 0
        ? `<div class="report-list">${reports.map(reportCard).join("")}</div>`
        : `<section class="panel empty-state">
             <span class="empty-icon">${icon("reports", 30)}</span>
             <h3>${hasFilters ? "No matching reports" : "No reports yet"}</h3>
             <p>${hasFilters ? "Try adjusting or clearing the filters." : state.user.role === "worker" ? "Submit your first report to start tracking hazards and corrective actions." : "Reports submitted by workers will appear here."}</p>
             ${hasFilters ? '<button class="btn btn-brand js-reset-reports" type="button">Clear filters</button>' : canCreate ? '<a class="btn btn-brand" href="#/reports/new">Create a report</a>' : ""}
           </section>`
    }`;
}

function bindReportsEvents() {
  const form = document.getElementById("reportFilterForm");
  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      state.reportFilters = {
        q: String(data.get("q") || "").trim(),
        status: String(data.get("status") || ""),
        temuan: String(data.get("temuan") || ""),
        division: String(data.get("division") || ""),
        lokasi_kerja: String(data.get("lokasi_kerja") || ""),
      };
      renderRoute();
    });
  }
  document.querySelectorAll(".js-reset-reports").forEach((button) => {
    button.addEventListener("click", () => {
      state.reportFilters = { ...DEFAULT_REPORT_FILTERS };
      renderRoute();
    });
  });
}

async function renderReports(seq) {
  renderShell({
    active: "reports",
    title: "Reports",
    subtitle: scopeCopy(),
    content: loadingBlock("Loading reports…"),
  });

  let reports;
  try {
    const query = queryString(state.reportFilters);
    const data = await api(`/reports${query}`);
    reports = data.reports;
  } catch (error) {
    if (isAuthError(error)) {
      handleAuthExpired();
      return;
    }
    if (seq !== renderSequence) return;
    setView(errorBlock(error.message || "Unable to load reports.", "/dashboard"));
    return;
  }
  if (seq !== renderSequence) return;

  setView(reportsHtml(reports));
  bindReportsEvents();
}

/* -------------------------------------------------------------------------- */
/* Report create / edit                                                       */
/* -------------------------------------------------------------------------- */

function reportFormHtml(report) {
  const isEdit = Boolean(report);
  const isHse = state.user.role === "hse";
  const meta = state.meta;
  const defaultDivision = meta.division.includes(state.user.division)
    ? state.user.division
    : meta.division[0];
  const incidentValue = report
    ? toDateTimeLocal(report.incident_at)
    : toDateTimeLocal(new Date().toISOString());
  const cancelHref = report ? `#/reports/${report.id}` : "#/reports";

  return `
    <div class="page-heading compact">
      <div>
        <a class="back-link" href="${cancelHref}">${icon("arrowLeft", 16)} ${isEdit ? `Back to ${escapeHtml(report.report_no)}` : "Back to reports"}</a>
        <h2>${isEdit ? "Edit report" : "New incident report"}</h2>
        <p>${isEdit ? "Update the details below. Required fields are marked with *." : "Record an unsafe finding, near miss, or incident. Fields marked with * are required."}</p>
      </div>
    </div>

    <form id="reportForm" class="panel form-panel">
      <div id="reportFormError" class="alert alert-danger d-none" role="alert"></div>

      <div class="form-section">
        <h3>Incident details</h3>
        <div class="row g-3">
          <div class="col-12">
            <label class="form-label" for="judul">Judul <span class="req">*</span></label>
            <input class="form-control" id="judul" name="judul" type="text" maxlength="200" required placeholder="Short summary of the finding" value="${escapeHtml(report?.judul || "")}" />
          </div>
          <div class="col-12">
            <label class="form-label" for="deskripsi">Deskripsi <span class="req">*</span></label>
            <textarea class="form-control" id="deskripsi" name="deskripsi" rows="5" maxlength="5000" required placeholder="What happened? Include equipment, people involved, and any immediate action taken.">${escapeHtml(report?.deskripsi || "")}</textarea>
          </div>
        </div>
      </div>

      <div class="form-section">
        <h3>Classification</h3>
        <div class="row g-3">
          <div class="col-md-6">
            <label class="form-label" for="temuan">Temuan <span class="req">*</span></label>
            <select class="form-select" id="temuan" name="temuan" required>${options(meta.temuan, report?.temuan || meta.temuan[0])}</select>
          </div>
          <div class="col-md-6">
            <label class="form-label" for="severity">Severity <span class="req">*</span></label>
            <select class="form-select" id="severity" name="severity" required>${options(meta.severity, report?.severity || "Medium")}</select>
          </div>
          <div class="col-md-6">
            <label class="form-label" for="lokasi_kerja">Lokasi kerja <span class="req">*</span></label>
            <select class="form-select" id="lokasi_kerja" name="lokasi_kerja" required>${options(meta.lokasi_kerja, report?.lokasi_kerja || meta.lokasi_kerja[0])}</select>
          </div>
          <div class="col-md-6">
            <label class="form-label" for="division">Division <span class="req">*</span></label>
            <select class="form-select" id="division" name="division" required>${options(meta.division, report?.division || defaultDivision)}</select>
          </div>
          <div class="col-md-6">
            <label class="form-label" for="incident_at">Tanggal kejadian <span class="req">*</span></label>
            <input class="form-control" id="incident_at" name="incident_at" type="datetime-local" required value="${escapeHtml(incidentValue)}" />
          </div>
        </div>
      </div>

      ${
        isHse
          ? `<div class="form-section">
              <div class="form-section-head">
                <h3>Corrective action</h3>
                <span class="optional-tag">HSE managed · optional</span>
              </div>
              <div class="row g-3">
                <div class="col-12">
                  <label class="form-label" for="tindakan_perbaikan">Tindakan perbaikan</label>
                  <textarea class="form-control" id="tindakan_perbaikan" name="tindakan_perbaikan" rows="3" maxlength="5000" placeholder="Describe the corrective action required or completed.">${escapeHtml(report?.tindakan_perbaikan || "")}</textarea>
                </div>
                <div class="col-md-6">
                  <label class="form-label" for="pic">PIC</label>
                  <input class="form-control" id="pic" name="pic" type="text" maxlength="200" placeholder="Person or team responsible" value="${escapeHtml(report?.pic || "")}" />
                </div>
                <div class="col-md-6">
                  <label class="form-label" for="due_date">Due date</label>
                  <input class="form-control" id="due_date" name="due_date" type="date" value="${escapeHtml(report?.due_date || "")}" />
                </div>
              </div>
            </div>`
          : ""
      }

      <div class="form-actions">
        <a class="btn btn-light" href="${cancelHref}">Cancel</a>
        <button class="btn btn-brand" type="submit">${isEdit ? "Save changes" : "Submit report"}</button>
      </div>
    </form>`;
}

function bindReportForm(report) {
  const form = document.getElementById("reportForm");
  const errorBox = document.getElementById("reportFormError");
  const isHse = state.user.role === "hse";
  const isEdit = Boolean(report);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideFormError(errorBox);

    const data = new FormData(form);
    const incidentAt = fromDateTimeLocal(String(data.get("incident_at") || ""));
    if (!incidentAt) {
      showFormError(errorBox, "Enter a valid incident date and time.");
      return;
    }

    const payload = {
      judul: String(data.get("judul") || ""),
      deskripsi: String(data.get("deskripsi") || ""),
      temuan: String(data.get("temuan") || ""),
      lokasi_kerja: String(data.get("lokasi_kerja") || ""),
      division: String(data.get("division") || ""),
      severity: String(data.get("severity") || ""),
      incident_at: incidentAt,
    };
    if (isHse) {
      payload.tindakan_perbaikan = String(data.get("tindakan_perbaikan") || "");
      payload.pic = String(data.get("pic") || "");
      payload.due_date = String(data.get("due_date") || "") || null;
    }

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, isEdit ? "Saving…" : "Submitting…");
    try {
      const response = isEdit
        ? await api(`/reports/${report.id}`, { method: "PATCH", body: payload })
        : await api("/reports", { method: "POST", body: payload });
      showToast(
        isEdit
          ? "Report updated successfully."
          : `Report ${response.report.report_no} submitted.`
      );
      navigate(`/reports/${response.report.id}`);
    } catch (error) {
      setBusy(button, false, isEdit ? "Save changes" : "Submit report");
      if (isAuthError(error)) {
        handleAuthExpired();
        return;
      }
      showFormError(errorBox, error.message || "Unable to save the report.");
    }
  });
}

async function renderReportForm(seq, id) {
  const isEdit = id !== undefined;

  if (!isEdit && !canCreateReport(state.user)) {
    showToast("Managers have read-only access.", "warning");
    navigate("/reports");
    return;
  }

  renderShell({
    active: isEdit ? "reports" : "new",
    title: isEdit ? "Edit report" : "New report",
    subtitle: isEdit ? "Update report details" : "Record a hazard, near miss, or incident",
    content: loadingBlock(isEdit ? "Loading report…" : "Preparing form…"),
  });

  if (!isEdit) {
    if (seq !== renderSequence) return;
    setView(reportFormHtml(null));
    bindReportForm(null);
    return;
  }

  let report;
  try {
    const data = await api(`/reports/${id}`);
    report = data.report;
  } catch (error) {
    if (isAuthError(error)) {
      handleAuthExpired();
      return;
    }
    if (seq !== renderSequence) return;
    setView(errorBlock(error.message || "Unable to load the report.", "/reports", "Back to reports"));
    return;
  }
  if (seq !== renderSequence) return;

  if (!canEditReport(state.user, report)) {
    showToast("This report can no longer be edited.", "warning");
    navigate(`/reports/${report.id}`);
    return;
  }

  setView(reportFormHtml(report));
  bindReportForm(report);
}

/* -------------------------------------------------------------------------- */
/* Report detail                                                              */
/* -------------------------------------------------------------------------- */

function historyHtml(history) {
  if (!history || history.length === 0) {
    return '<li class="muted-copy">No status history recorded yet.</li>';
  }
  return history
    .map((item) => {
      const title = item.from_status
        ? `${statusLabel(item.from_status)} → ${statusLabel(item.to_status)}`
        : `Report ${statusLabel(item.to_status).toLowerCase()}`;
      return `
        <li class="timeline-item">
          <span class="timeline-dot dot-${escapeHtml(item.to_status)}"></span>
          <div class="timeline-body">
            <strong>${escapeHtml(title)}</strong>
            <p>${escapeHtml(item.note)}</p>
            <small>${escapeHtml(item.changed_by_name)} · ${escapeHtml(formatDateTime(item.created_at))}</small>
          </div>
        </li>`;
    })
    .join("");
}

function reportDetailHtml(report) {
  const role = state.user.role;
  const isHse = canChangeStatus(state.user);
  const editable = canEditReport(state.user, report);
  const nextStatuses = state.meta.transitions?.[report.status] || [];
  const hasAction = Boolean(report.tindakan_perbaikan || report.pic || report.due_date);

  const notice =
    role === "manager"
      ? `<div class="notice-banner">${icon("lock", 17)}<span><strong>Read-only view.</strong> Managers can review all reports and dashboards; HSE handles triage and closures.</span></div>`
      : role === "worker" && report.status !== "submitted"
        ? `<div class="notice-banner">${icon("lock", 17)}<span><strong>This report is locked for editing.</strong> HSE has started reviewing it, so only HSE can update it now.</span></div>`
        : "";

  const actionSection = hasAction
    ? `<div class="action-grid">
        <div class="action-block action-wide">
          <span class="field-label">Tindakan perbaikan</span>
          <p class="prose">${escapeHtml(report.tindakan_perbaikan) || "—"}</p>
        </div>
        <div class="action-block">
          <span class="field-label">PIC</span>
          <p>${escapeHtml(report.pic) || "—"}</p>
        </div>
        <div class="action-block">
          <span class="field-label">Due date</span>
          <p>${report.due_date ? escapeHtml(formatDate(report.due_date)) : "—"}</p>
        </div>
      </div>`
    : `<p class="muted-copy">${
        isHse
          ? "No corrective action has been recorded yet. Use Edit report to add a PIC, due date, and corrective action."
          : "HSE has not recorded corrective action details yet."
      }</p>`;

  const workflowSection = isHse
    ? `<section class="panel workflow-panel">
        <header class="panel-heading"><h3>Update status</h3><span>HSE workflow</span></header>
        ${
          nextStatuses.length > 0
            ? `<p class="muted-copy">Current status: ${statusBadge(report.status)}. Choose the next step and add an optional note for the audit trail.</p>
               <form id="statusForm" class="status-form">
                 <div id="statusFormError" class="alert alert-danger d-none" role="alert"></div>
                 <label class="form-label" for="statusSelect">Next status</label>
                 <select id="statusSelect" name="status" class="form-select" required>
                   ${nextStatuses.map((next) => `<option value="${escapeHtml(next)}">${escapeHtml(statusLabel(next))}</option>`).join("")}
                 </select>
                 <label class="form-label mt-3" for="statusNote">Note <span class="text-muted fw-normal">(optional)</span></label>
                 <textarea id="statusNote" name="note" class="form-control" rows="2" maxlength="1000" placeholder="Add context for this status change"></textarea>
                 <button class="btn btn-brand mt-3" type="submit">Update status</button>
               </form>`
            : '<p class="muted-copy">No further status changes are available.</p>'
        }
      </section>`
    : "";

  return `
    <div class="detail-head">
      <a class="back-link" href="#/reports">${icon("arrowLeft", 16)} Back to reports</a>
      <div class="detail-title-row">
        <div class="detail-title-copy">
          <span class="eyebrow">${escapeHtml(report.report_no)}</span>
          <h2>${escapeHtml(report.judul)}</h2>
          <div class="detail-badges">${statusBadge(report.status)} ${severityBadge(report.severity)}</div>
        </div>
        ${editable ? `<a class="btn btn-outline-brand" href="#/reports/${report.id}/edit">${icon("edit", 17)} Edit report</a>` : ""}
      </div>
    </div>

    ${notice}

    <div class="detail-layout">
      <div class="detail-main">
        <section class="panel">
          <header class="panel-heading"><h3>Description</h3></header>
          <p class="prose">${escapeHtml(report.deskripsi)}</p>
        </section>

        <section class="panel">
          <header class="panel-heading"><h3>Corrective action</h3></header>
          ${actionSection}
        </section>

        ${workflowSection}
      </div>

      <aside class="detail-side">
        <section class="panel">
          <header class="panel-heading"><h3>Report details</h3></header>
          <dl class="detail-list">
            <div><dt>Temuan</dt><dd>${escapeHtml(report.temuan)}</dd></div>
            <div><dt>Lokasi kerja</dt><dd>${escapeHtml(report.lokasi_kerja)}</dd></div>
            <div><dt>Division</dt><dd>${escapeHtml(report.division)}</dd></div>
            <div><dt>Severity</dt><dd>${severityBadge(report.severity)}</dd></div>
            <div><dt>Tanggal kejadian</dt><dd>${escapeHtml(formatDateTime(report.incident_at))}</dd></div>
            <div><dt>Reporter</dt><dd>${escapeHtml(report.reporter_name)}</dd></div>
            <div><dt>Created</dt><dd>${escapeHtml(formatDateTime(report.created_at))}</dd></div>
            <div><dt>Last updated</dt><dd>${escapeHtml(formatDateTime(report.updated_at))}</dd></div>
          </dl>
        </section>

        <section class="panel">
          <header class="panel-heading"><h3>Status history</h3></header>
          <ol class="timeline">${historyHtml(report.history)}</ol>
        </section>
      </aside>
    </div>`;
}

function bindReportDetail(report) {
  const form = document.getElementById("statusForm");
  if (!form) return;
  const errorBox = document.getElementById("statusFormError");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideFormError(errorBox);
    const data = new FormData(form);
    const body = { status: String(data.get("status") || "") };
    const note = String(data.get("note") || "").trim();
    if (note) body.note = note;

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, "Updating…");
    try {
      const response = await api(`/reports/${report.id}/status`, {
        method: "POST",
        body,
      });
      showToast(`Status updated to ${statusLabel(response.report.status)}.`);
      renderRoute();
    } catch (error) {
      setBusy(button, false, "Update status");
      if (isAuthError(error)) {
        handleAuthExpired();
        return;
      }
      showFormError(errorBox, error.message || "Unable to update the status.");
    }
  });
}

async function renderReportDetail(seq, id) {
  renderShell({
    active: "reports",
    title: "Report detail",
    subtitle: "Loading report…",
    content: loadingBlock("Loading report…"),
  });

  let report;
  try {
    const data = await api(`/reports/${id}`);
    report = data.report;
  } catch (error) {
    if (isAuthError(error)) {
      handleAuthExpired();
      return;
    }
    if (seq !== renderSequence) return;
    setHeader("Report detail", "Unable to load report");
    setView(errorBlock(error.message || "Unable to load the report.", "/reports", "Back to reports"));
    return;
  }
  if (seq !== renderSequence) return;

  setHeader(report.report_no, report.judul);
  setView(reportDetailHtml(report));
  bindReportDetail(report);
}

/* -------------------------------------------------------------------------- */
/* Router                                                                     */
/* -------------------------------------------------------------------------- */

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const segments = raw.split("/").filter(Boolean);

  if (segments.length === 0 || (segments.length === 1 && segments[0] === "dashboard")) {
    return { name: "dashboard" };
  }
  if (segments[0] === "reports") {
    if (segments.length === 1) return { name: "reports" };
    if (segments.length === 2 && segments[1] === "new") return { name: "report-new" };
    const id = Number(segments[1]);
    if (Number.isInteger(id) && id > 0) {
      if (segments.length === 2) return { name: "report-detail", id };
      if (segments.length === 3 && segments[2] === "edit") {
        return { name: "report-edit", id };
      }
    }
  }
  return { name: "not-found" };
}

async function renderRoute() {
  if (!state.user || !state.meta) {
    renderLogin();
    return;
  }

  const seq = ++renderSequence;
  disposeCharts();
  state.sidebarOpen = false;

  const route = parseRoute();
  switch (route.name) {
    case "dashboard":
      await renderDashboard(seq);
      break;
    case "reports":
      await renderReports(seq);
      break;
    case "report-new":
      await renderReportForm(seq, undefined);
      break;
    case "report-edit":
      await renderReportForm(seq, route.id);
      break;
    case "report-detail":
      await renderReportDetail(seq, route.id);
      break;
    default:
      renderShell({
        active: "dashboard",
        title: "Page not found",
        content: errorBlock("The page you are looking for does not exist."),
      });
  }
}

/* -------------------------------------------------------------------------- */
/* Global events and boot                                                     */
/* -------------------------------------------------------------------------- */

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
  if (!target) return;

  const action = target.dataset.action;
  if (action === "open-sidebar") {
    state.sidebarOpen = true;
    updateSidebarClasses();
  } else if (action === "close-sidebar") {
    state.sidebarOpen = false;
    updateSidebarClasses();
  } else if (action === "logout") {
    event.preventDefault();
    handleLogout();
  } else if (action === "demo-login") {
    event.preventDefault();
    const form = document.getElementById("loginForm");
    if (!form) return;
    form.email.value = target.dataset.email || "";
    form.password.value = "demo1234";
    form.requestSubmit();
  }
});

window.addEventListener("hashchange", () => {
  renderRoute();
});

window.addEventListener("resize", () => {
  for (const chart of charts) chart.resize();
});

async function boot() {
  try {
    const { user } = await api("/auth/me");
    state.user = user;
    state.meta = await api("/meta");
    if (!window.location.hash) {
      window.history.replaceState(null, "", "#/dashboard");
    }
    renderRoute();
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 0)) {
      renderLogin(error.status === 0 ? error.message : "");
    } else {
      renderLogin(error.message || "Unable to load the app.");
    }
  }
}

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("Service worker registration failed:", error);
    });
  });
}

boot();

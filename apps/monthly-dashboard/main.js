import "admin-lte";
import * as XLSX from "xlsx";
import * as echarts from "echarts";

const fileInput = document.getElementById("file");
const dropzone = document.getElementById("dropzone");
const statusBox = document.getElementById("status");
const chartHint = document.getElementById("chartHint");
const monthSection = document.getElementById("monthSection");
const monthSelect = document.getElementById("monthSelect");
const responseTableBody = document.getElementById("responseTableBody");

const totalEl = document.getElementById("total");
const monthsEl = document.getElementById("months");
const monthTotalEl = document.getElementById("monthTotal");
const monthTotalLabel = document.getElementById("monthTotalLabel");
const avgSatisfactionEl = document.getElementById("avgSatisfaction");
const avgSatisfactionLabel = document.getElementById("avgSatisfactionLabel");

const detailTotalEl = document.getElementById("detailTotal");
const detailSatisfactionEl = document.getElementById("detailSatisfaction");
const detailUnsafeActionEl = document.getElementById("detailUnsafeAction");
const detailUnsafeConditionEl = document.getElementById("detailUnsafeCondition");
const tableMonthLabel = document.getElementById("tableMonthLabel");

const ACCEPTED_EXTENSIONS = /\.(xlsx|xls|csv)$/i;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const COLUMN_ALIASES = {
  timestamp: ["timestamp", "date", "waktu", "tanggal"],
  name: ["name", "nama"],
  division: ["division", "divisi"],
  satisfaction: ["satisfaction", "kepuasan", "rating"],
  feedback: ["feedback", "masukan", "saran", "komentar", "comment"],
  temuan: ["temuan", "finding", "findings"],
  location: ["lokasi kerja", "lokasi", "location", "work location", "site"],
};

const COLUMN_LABELS = {
  name: "Name",
  division: "Division",
  satisfaction: "Satisfaction",
  feedback: "Feedback",
  temuan: "Temuan",
  location: "Lokasi kerja",
};

const DETAIL_CHART_IDS = {
  temuan: "temuanChart",
  location: "locationChart",
  division: "divisionChart",
  satisfaction: "satisfactionChart",
};

const TEMUAN_COLORS = {
  "unsafe action": "#dc3545",
  "unsafe condition": "#ffc107",
  "(not specified)": "#adb5bd",
};
const OTHER_COLORS = [
  "#0d6efd",
  "#198754",
  "#6f42c1",
  "#fd7e14",
  "#20c997",
  "#6610f2",
  "#d63384",
  "#0dcaf0",
];

const state = {
  responses: [],
  months: [],
  countsByMonth: {},
  selectedMonth: null,
};

const monthlyChart = echarts.init(document.getElementById("chart"));
const detailCharts = {};

function getDetailChart(name) {
  if (!detailCharts[name]) {
    detailCharts[name] = echarts.init(document.getElementById(DETAIL_CHART_IDS[name]));
  }
  return detailCharts[name];
}

function showStatus(message, type = "info") {
  statusBox.className = `alert alert-${type}`;
  statusBox.textContent = message;
}

function hideStatus() {
  statusBox.className = "alert d-none";
  statusBox.textContent = "";
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function monthKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function monthLabel(key, short = false) {
  const [year, month] = key.split("-").map(Number);
  const names = short ? MONTH_SHORT : MONTH_NAMES;
  return `${names[month - 1]} ${year}`;
}

function formatDateTime(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function asText(value) {
  if (value == null) return "";
  if (value instanceof Date) return isNaN(value) ? "" : formatDateTime(value);
  return String(value).trim();
}

/* -------------------------------------------------------------------------- */
/* Date parsing                                                               */
/* -------------------------------------------------------------------------- */

function excelSerialToDate(serial) {
  if (XLSX.SSF && typeof XLSX.SSF.parse_date_code === "function") {
    const parsed = XLSX.SSF.parse_date_code(serial);
    if (parsed && parsed.y) {
      return new Date(
        parsed.y,
        parsed.m - 1,
        parsed.d,
        parsed.H || 0,
        parsed.M || 0,
        Math.floor(parsed.S || 0)
      );
    }
  }
  const utc = new Date(Math.round((serial - 25569) * 86400 * 1000));
  if (isNaN(utc)) return null;
  return new Date(
    utc.getUTCFullYear(),
    utc.getUTCMonth(),
    utc.getUTCDate(),
    utc.getUTCHours(),
    utc.getUTCMinutes(),
    utc.getUTCSeconds()
  );
}

function parseDateValue(value) {
  if (value == null || value === "") return null;

  if (value instanceof Date) {
    return isNaN(value) ? null : value;
  }

  // Excel stores dates as serial numbers (e.g. 46027 = 2026-01-05).
  if (typeof value === "number") {
    if (!isFinite(value) || value <= 0) return null;
    return excelSerialToDate(value);
  }

  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;

    const native = new Date(text);
    if (!isNaN(native)) return native;

    // Fall back to DD/MM/YYYY (or DD-MM-YYYY) style dates.
    const match = text.match(
      /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (match) {
      let year = Number(match[3]);
      if (year < 100) year += 2000;
      const day = Number(match[1]);
      const month = Number(match[2]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const date = new Date(
          year,
          month - 1,
          day,
          Number(match[4] || 0),
          Number(match[5] || 0),
          Number(match[6] || 0)
        );
        if (!isNaN(date)) return date;
      }
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Column detection                                                           */
/* -------------------------------------------------------------------------- */

function getColumnNames(rows) {
  const names = [];
  const seen = new Set();
  for (const row of rows.slice(0, 25)) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        names.push(key);
      }
    }
  }
  return names;
}

function normalizeHeader(key) {
  return String(key).trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

function findColumn(columns, aliases) {
  const normalized = columns.map((key) => ({ key, norm: normalizeHeader(key) }));

  for (const alias of aliases) {
    const exact = normalized.find((column) => column.norm === alias);
    if (exact) return exact.key;
  }
  for (const alias of aliases) {
    if (alias.length < 3) continue;
    const partial = normalized.find((column) => column.norm.includes(alias));
    if (partial) return partial.key;
  }
  return null;
}

function looksLikeDateColumn(rows, key) {
  let checked = 0;
  let dates = 0;
  for (const row of rows.slice(0, 50)) {
    const value = row[key];
    if (value == null || value === "") continue;
    checked++;
    if (value instanceof Date) {
      dates++;
    } else if (typeof value === "string" && /[\/\-.:]/.test(value) && parseDateValue(value)) {
      dates++;
    }
  }
  return checked > 0 && dates / checked >= 0.6;
}

function detectColumns(rows) {
  const names = getColumnNames(rows);
  const columns = {};

  columns.timestamp = findColumn(names, COLUMN_ALIASES.timestamp);
  if (!columns.timestamp) {
    columns.timestamp = names.find((key) => looksLikeDateColumn(rows, key)) || null;
  }

  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    if (field === "timestamp") continue;
    columns[field] = findColumn(names, aliases);
  }

  return { names, columns };
}

function readFirstNonEmptySheet(workbook) {
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet["!ref"]) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });
    if (rows.length > 0) return { sheetName, rows };
  }
  return null;
}

function parseSatisfaction(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const parsed = Number(String(value).replace(",", ".").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function buildResponses(rows, columns) {
  const responses = [];
  let skipped = 0;

  for (const row of rows) {
    const timestamp = parseDateValue(row[columns.timestamp]);
    if (!timestamp) {
      skipped++;
      continue;
    }

    responses.push({
      timestamp,
      name: columns.name ? asText(row[columns.name]) : "",
      division: columns.division ? asText(row[columns.division]) : "",
      satisfaction: columns.satisfaction ? parseSatisfaction(row[columns.satisfaction]) : null,
      feedback: columns.feedback ? asText(row[columns.feedback]) : "",
      temuan: columns.temuan ? asText(row[columns.temuan]) : "",
      location: columns.location ? asText(row[columns.location]) : "",
    });
  }

  responses.sort((a, b) => a.timestamp - b.timestamp);
  return { responses, skipped };
}

/* -------------------------------------------------------------------------- */
/* Aggregation helpers                                                        */
/* -------------------------------------------------------------------------- */

function countBy(responses, getValue) {
  const counts = new Map();
  for (const response of responses) {
    const raw = getValue(response);
    const label = raw === "" || raw == null ? "(not specified)" : String(raw);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function averageSatisfaction(responses) {
  const values = responses
    .map((response) => response.satisfaction)
    .filter((value) => typeof value === "number");
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function formatAverage(responses) {
  const average = averageSatisfaction(responses);
  return average == null ? "-" : average.toFixed(1);
}

function responsesInMonth(key) {
  return state.responses.filter((response) => monthKey(response.timestamp) === key);
}

/* -------------------------------------------------------------------------- */
/* Dashboard rendering                                                        */
/* -------------------------------------------------------------------------- */

function resetDashboard() {
  state.responses = [];
  state.months = [];
  state.countsByMonth = {};
  state.selectedMonth = null;

  totalEl.textContent = "0";
  monthsEl.textContent = "0";
  monthTotalEl.textContent = "0";
  monthTotalLabel.textContent = "-";
  avgSatisfactionEl.textContent = "-";
  avgSatisfactionLabel.textContent = "-";

  monthlyChart.clear();
  Object.values(detailCharts).forEach((chart) => chart.clear());

  monthSection.classList.add("d-none");
  chartHint.classList.add("d-none");
  monthSelect.innerHTML = "";
  responseTableBody.replaceChildren();
}

function renderMonthlyChart() {
  const keys = state.months;
  monthlyChart.setOption(
    {
      tooltip: { trigger: "axis" },
      grid: { left: 28, right: 16, top: 40, bottom: 8, containLabel: true },
      xAxis: {
        type: "category",
        data: keys.map((key) => monthLabel(key, true)),
        axisLabel: { interval: 0, rotate: keys.length > 8 ? 35 : 0 },
      },
      yAxis: { type: "value", name: "Responses", minInterval: 1 },
      series: [
        {
          type: "bar",
          cursor: "pointer",
          barMaxWidth: 44,
          label: { show: true, position: "top" },
          data: keys.map((key) => ({
            value: state.countsByMonth[key],
            itemStyle: {
              color: key === state.selectedMonth ? "#0d6efd" : "#9ec5fe",
              borderRadius: [4, 4, 0, 0],
            },
          })),
        },
      ],
    },
    true
  );
}

function populateMonthSelect() {
  monthSelect.innerHTML = "";
  for (const key of state.months) {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = `${monthLabel(key)} (${state.countsByMonth[key]})`;
    monthSelect.append(option);
  }
  monthSelect.value = state.selectedMonth;
}

function renderSummaryBoxes(responses) {
  const key = state.selectedMonth;
  const label = key ? monthLabel(key) : "-";
  const average = formatAverage(responses);

  monthTotalEl.textContent = String(responses.length);
  monthTotalLabel.textContent = label;
  avgSatisfactionEl.textContent = average;
  avgSatisfactionLabel.textContent = key ? monthLabel(key, true) : "-";
}

function updateSelectedMonthStats(responses) {
  detailTotalEl.textContent = String(responses.length);
  detailSatisfactionEl.textContent = formatAverage(responses);

  let unsafeAction = 0;
  let unsafeCondition = 0;
  for (const response of responses) {
    const finding = response.temuan.trim().toLowerCase();
    if (finding === "unsafe action") unsafeAction++;
    else if (finding === "unsafe condition") unsafeCondition++;
  }
  detailUnsafeActionEl.textContent = String(unsafeAction);
  detailUnsafeConditionEl.textContent = String(unsafeCondition);
}

function renderTemuanChart(responses) {
  const entries = countBy(responses, (response) => response.temuan);
  let otherIndex = 0;

  const data = entries.map(([name, value]) => {
    let color = TEMUAN_COLORS[name.toLowerCase()];
    if (!color) {
      color = OTHER_COLORS[otherIndex % OTHER_COLORS.length];
      otherIndex++;
    }
    return { name, value, itemStyle: { color } };
  });

  getDetailChart("temuan").setOption(
    {
      tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
      legend: { bottom: 0, type: "scroll" },
      series: [
        {
          type: "pie",
          radius: ["42%", "68%"],
          center: ["50%", "44%"],
          avoidLabelOverlap: true,
          label: { formatter: "{b}\n{c}" },
          data,
        },
      ],
    },
    true
  );
}

function renderHorizontalBarChart(chartName, entries, color) {
  const names = entries.map(([name]) => name);
  const values = entries.map(([, value]) => value);

  getDetailChart(chartName).setOption(
    {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 8, right: 36, top: 8, bottom: 8, containLabel: true },
      xAxis: { type: "value", minInterval: 1 },
      yAxis: { type: "category", inverse: true, data: names },
      series: [
        {
          type: "bar",
          barMaxWidth: 26,
          data: values,
          itemStyle: { color, borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: "right" },
        },
      ],
    },
    true
  );
}

function renderSatisfactionChart(responses) {
  const baseCategories = ["1", "2", "3", "4", "5"];
  const counts = new Map(baseCategories.map((label) => [label, 0]));
  let unspecified = 0;

  for (const response of responses) {
    if (response.satisfaction == null) {
      unspecified++;
      continue;
    }
    const label = Number.isInteger(response.satisfaction)
      ? String(response.satisfaction)
      : response.satisfaction.toFixed(1);
    counts.set(label, (counts.get(label) || 0) + 1);
  }

  const categories = [...counts.keys()].sort((a, b) => Number(a) - Number(b));
  if (unspecified > 0) categories.push("(not specified)");
  counts.set("(not specified)", unspecified);

  const colors = {
    1: "#dc3545",
    2: "#fd7e14",
    3: "#ffc107",
    4: "#0dcaf0",
    5: "#198754",
  };

  getDetailChart("satisfaction").setOption(
    {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
      xAxis: { type: "category", data: categories },
      yAxis: { type: "value", minInterval: 1 },
      series: [
        {
          type: "bar",
          barMaxWidth: 40,
          label: {
            show: true,
            position: "top",
            formatter: (params) => (params.value > 0 ? params.value : ""),
          },
          data: categories.map((label) => ({
            value: counts.get(label) || 0,
            itemStyle: { color: colors[label] || "#6c757d", borderRadius: [4, 4, 0, 0] },
          })),
        },
      ],
    },
    true
  );
}

function renderTable(responses) {
  responseTableBody.replaceChildren();

  if (responses.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 7;
    cell.className = "text-center text-muted py-3";
    cell.textContent = "No responses in this month.";
    row.append(cell);
    responseTableBody.append(row);
    return;
  }

  for (const response of responses) {
    const row = document.createElement("tr");
    const values = [
      formatDateTime(response.timestamp),
      response.name,
      response.division,
      response.satisfaction == null ? "" : String(response.satisfaction),
      response.feedback,
      response.temuan,
      response.location,
    ];

    values.forEach((value, index) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      if (index === 0) cell.className = "text-nowrap";
      if (index === 3) cell.className = "text-center";
      row.append(cell);
    });
    responseTableBody.append(row);
  }
}

function renderMonthDetail() {
  const key = state.selectedMonth;
  const responses = responsesInMonth(key);
  const fullLabel = key ? monthLabel(key) : "-";

  tableMonthLabel.textContent = fullLabel;
  updateSelectedMonthStats(responses);

  renderTemuanChart(responses);
  renderHorizontalBarChart(
    "location",
    countBy(responses, (response) => response.location),
    "#0d6efd"
  );
  renderHorizontalBarChart(
    "division",
    countBy(responses, (response) => response.division),
    "#198754"
  );
  renderSatisfactionChart(responses);
  renderTable(responses);

  Object.values(detailCharts).forEach((chart) => chart.resize());
}

function selectMonth(key) {
  if (!state.months.includes(key)) return;
  state.selectedMonth = key;
  monthSelect.value = key;

  renderMonthlyChart();

  const responses = responsesInMonth(key);
  renderSummaryBoxes(responses);
  renderMonthDetail();
  monthlyChart.resize();
}

/* -------------------------------------------------------------------------- */
/* File handling                                                              */
/* -------------------------------------------------------------------------- */

async function handleFile(file) {
  if (!file) return;

  hideStatus();
  resetDashboard();

  if (!ACCEPTED_EXTENSIONS.test(file.name)) {
    showStatus(`"${file.name}" is not an .xlsx, .xls, or .csv file.`, "danger");
    return;
  }

  let workbook;
  try {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  } catch (error) {
    console.error(error);
    showStatus(
      `Could not read "${file.name}". Make sure it is a valid, unencrypted Excel or CSV file. (${error.message || error})`,
      "danger"
    );
    return;
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    showStatus(`No sheets found in "${file.name}".`, "danger");
    return;
  }

  const sheet = readFirstNonEmptySheet(workbook);
  if (!sheet) {
    showStatus(`"${file.name}" has no data rows.`, "warning");
    return;
  }

  const { sheetName, rows } = sheet;
  const { names, columns } = detectColumns(rows);

  if (!columns.timestamp) {
    const available = names.slice(0, 12).join(", ") || "(none)";
    showStatus(
      `Could not find a Timestamp/date column in sheet "${sheetName}". Columns found: ${available}`,
      "danger"
    );
    return;
  }

  const { responses, skipped } = buildResponses(rows, columns);

  if (responses.length === 0) {
    showStatus(
      `Read ${rows.length} rows from sheet "${sheetName}", but none of the values in column "${columns.timestamp}" could be parsed as dates.`,
      "warning"
    );
    return;
  }

  const countsByMonth = {};
  for (const response of responses) {
    const key = monthKey(response.timestamp);
    countsByMonth[key] = (countsByMonth[key] || 0) + 1;
  }

  state.responses = responses;
  state.countsByMonth = countsByMonth;
  state.months = Object.keys(countsByMonth).sort();
  state.selectedMonth = state.months[state.months.length - 1];

  totalEl.textContent = String(responses.length);
  monthsEl.textContent = String(state.months.length);

  monthSection.classList.remove("d-none");
  chartHint.classList.remove("d-none");
  populateMonthSelect();

  renderMonthlyChart();

  const monthResponses = responsesInMonth(state.selectedMonth);
  renderSummaryBoxes(monthResponses);
  renderMonthDetail();
  monthlyChart.resize();

  const missing = Object.entries(COLUMN_LABELS)
    .filter(([field]) => !columns[field])
    .map(([, label]) => label);

  const notes = [];
  if (missing.length > 0) notes.push(`missing column(s): ${missing.join(", ")}`);
  if (skipped > 0) notes.push(`${skipped} row(s) without a valid date were skipped`);

  const summary = `Loaded "${file.name}" (sheet "${sheetName}"): ${responses.length} responses across ${state.months.length} months.`;
  if (notes.length > 0) {
    showStatus(`${summary} Note: ${notes.join("; ")}.`, "warning");
  } else {
    showStatus(summary, "success");
  }
}

function syncFileInput(file) {
  try {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    fileInput.files = transfer.files;
  } catch {
    // Older browsers may not allow assigning fileInput.files; the file is still handled.
  }
}

function hasDraggedFiles(event) {
  return Boolean(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes("Files"));
}

fileInput.addEventListener("change", (event) => {
  handleFile(event.target.files && event.target.files[0]);
});

monthSelect.addEventListener("change", () => {
  selectMonth(monthSelect.value);
});

monthlyChart.on("click", (params) => {
  if (params.componentType !== "series") return;
  const key = state.months[params.dataIndex];
  if (key) selectMonth(key);
});

window.addEventListener("resize", () => {
  monthlyChart.resize();
  Object.values(detailCharts).forEach((chart) => chart.resize());
});

let dragDepth = 0;
window.addEventListener("dragenter", (event) => {
  if (!hasDraggedFiles(event)) return;
  dragDepth++;
  dropzone.classList.add("dragover");
});
window.addEventListener("dragleave", (event) => {
  if (!hasDraggedFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropzone.classList.remove("dragover");
});
window.addEventListener("dragover", (event) => {
  if (hasDraggedFiles(event)) event.preventDefault();
});
window.addEventListener("drop", (event) => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  dropzone.classList.remove("dragover");
  const file = event.dataTransfer.files && event.dataTransfer.files[0];
  if (!file) return;
  syncFileInput(file);
  handleFile(file);
});

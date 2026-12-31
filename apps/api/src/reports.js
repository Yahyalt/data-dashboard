import {
  DIVISIONS,
  LOKASI_KERJA,
  OPEN_STATUSES,
  SEVERITIES,
  STATUSES,
  STATUS_LABELS,
  STATUS_TRANSITIONS,
  TEMUAN,
} from "./constants.js";
import { HttpError } from "./errors.js";

const CORE_STRING_FIELDS = {
  judul: 200,
  deskripsi: 5000,
};
const ENUM_FIELDS = {
  temuan: TEMUAN,
  lokasi_kerja: LOKASI_KERJA,
  division: DIVISIONS,
  severity: SEVERITIES,
};
const CORRECTIVE_FIELDS = {
  tindakan_perbaikan: 5000,
  pic: 200,
};

function nowIso() {
  return new Date().toISOString();
}

function parseReportId(id) {
  const value = Number(id);
  if (!Number.isInteger(value) || value <= 0) {
    throw new HttpError(400, "Invalid report id.");
  }
  return value;
}

function parseIncidentAt(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new HttpError(400, "incident_at is required.");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, "incident_at must be a valid date/time.");
  }
  return date.toISOString();
}

function parseDueDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, "due_date must use YYYY-MM-DD format.");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, "due_date must be a valid date.");
  }
  return value;
}

function parseText(value, field, maxLength, { allowEmpty = false } = {}) {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (!allowEmpty && trimmed === "") {
    throw new HttpError(400, `${field} is required.`);
  }
  if (trimmed.length > maxLength) {
    throw new HttpError(400, `${field} must be at most ${maxLength} characters.`);
  }
  return trimmed;
}

function parseCoreFields(input, { partial }) {
  const values = {};

  for (const [field, maxLength] of Object.entries(CORE_STRING_FIELDS)) {
    if (input[field] === undefined) {
      if (!partial) throw new HttpError(400, `${field} is required.`);
      continue;
    }
    values[field] = parseText(input[field], field, maxLength);
  }

  for (const [field, allowed] of Object.entries(ENUM_FIELDS)) {
    if (input[field] === undefined) {
      if (!partial) throw new HttpError(400, `${field} is required.`);
      continue;
    }
    const value = input[field];
    if (typeof value !== "string" || !allowed.includes(value)) {
      throw new HttpError(400, `${field} must be one of: ${allowed.join(", ")}.`);
    }
    values[field] = value;
  }

  if (input.incident_at === undefined) {
    if (!partial) throw new HttpError(400, "incident_at is required.");
  } else {
    values.incident_at = parseIncidentAt(input.incident_at);
  }

  return values;
}

function hasCorrectiveKeys(input) {
  return Object.keys(CORRECTIVE_FIELDS).some((key) => input[key] !== undefined) ||
    input.due_date !== undefined;
}

function parseCorrectiveFields(input, { partial }) {
  const values = {};

  for (const [field, maxLength] of Object.entries(CORRECTIVE_FIELDS)) {
    if (input[field] === undefined) {
      if (!partial) values[field] = "";
      continue;
    }
    values[field] = parseText(input[field], field, maxLength, { allowEmpty: true });
  }

  if (input.due_date === undefined) {
    if (!partial) values.due_date = null;
  } else {
    values.due_date = parseDueDate(input.due_date);
  }

  return values;
}

function validateFilters(filters = {}) {
  const clean = {};
  if (filters.status) {
    if (!STATUSES.includes(filters.status)) {
      throw new HttpError(400, `status must be one of: ${STATUSES.join(", ")}.`);
    }
    clean.status = filters.status;
  }
  for (const [field, allowed] of Object.entries({
    temuan: TEMUAN,
    division: DIVISIONS,
    lokasi_kerja: LOKASI_KERJA,
  })) {
    if (!filters[field]) continue;
    if (!allowed.includes(filters[field])) {
      throw new HttpError(400, `${field} must be one of: ${allowed.join(", ")}.`);
    }
    clean[field] = filters[field];
  }
  if (filters.q) {
    const q = String(filters.q).trim();
    if (q.length > 100) {
      throw new HttpError(400, "q must be at most 100 characters.");
    }
    if (q) clean.q = q;
  }
  return clean;
}

function toReport(row) {
  return {
    id: Number(row.id),
    report_no: row.report_no,
    reporter_id: Number(row.reporter_id),
    reporter_name: row.reporter_name,
    judul: row.judul,
    deskripsi: row.deskripsi,
    temuan: row.temuan,
    lokasi_kerja: row.lokasi_kerja,
    division: row.division,
    severity: row.severity,
    incident_at: row.incident_at,
    status: row.status,
    tindakan_perbaikan: row.tindakan_perbaikan,
    pic: row.pic,
    due_date: row.due_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function reportSelect() {
  return `SELECT r.*, u.name AS reporter_name
          FROM reports r
          JOIN users u ON u.id = r.reporter_id`;
}

export function getReportRow(db, id) {
  const reportId = parseReportId(id);
  const row = db
    .prepare(`${reportSelect()} WHERE r.id = ?`)
    .get(reportId);
  if (!row) throw new HttpError(404, "Report not found.");
  return toReport(row);
}

function assertCanView(user, report) {
  if (user.role === "worker" && report.reporter_id !== user.id) {
    throw new HttpError(403, "You can only view your own reports.");
  }
}

export function listReports(db, user, rawFilters = {}) {
  const filters = validateFilters(rawFilters);
  const clauses = [];
  const params = [];

  if (user.role === "worker") {
    clauses.push("r.reporter_id = ?");
    params.push(user.id);
  }
  if (filters.status) {
    clauses.push("r.status = ?");
    params.push(filters.status);
  }
  if (filters.temuan) {
    clauses.push("r.temuan = ?");
    params.push(filters.temuan);
  }
  if (filters.division) {
    clauses.push("r.division = ?");
    params.push(filters.division);
  }
  if (filters.lokasi_kerja) {
    clauses.push("r.lokasi_kerja = ?");
    params.push(filters.lokasi_kerja);
  }
  if (filters.q) {
    const like = `%${filters.q}%`;
    clauses.push(
      "(r.judul LIKE ? OR r.deskripsi LIKE ? OR r.report_no LIKE ? OR u.name LIKE ?)"
    );
    params.push(like, like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `${reportSelect()} ${where}
       ORDER BY r.created_at DESC, r.id DESC`
    )
    .all(...params);
  return rows.map(toReport);
}

export function getReport(db, user, id) {
  const report = getReportRow(db, id);
  assertCanView(user, report);

  const history = db
    .prepare(
      `SELECT h.id, h.from_status, h.to_status, h.note, h.changed_by,
              u.name AS changed_by_name, h.created_at
       FROM report_history h
       JOIN users u ON u.id = h.changed_by
       WHERE h.report_id = ?
       ORDER BY h.created_at ASC, h.id ASC`
    )
    .all(report.id)
    .map((row) => ({
      id: Number(row.id),
      from_status: row.from_status,
      to_status: row.to_status,
      note: row.note,
      changed_by: Number(row.changed_by),
      changed_by_name: row.changed_by_name,
      created_at: row.created_at,
    }));

  return { ...report, history };
}

export function createReport(db, user, input = {}) {
  if (user.role === "manager") {
    throw new HttpError(403, "Managers have read-only access.");
  }
  if (
    input.status !== undefined &&
    input.status !== "submitted"
  ) {
    throw new HttpError(400, "New reports always start with status submitted.");
  }
  if (user.role === "worker" && hasCorrectiveKeys(input)) {
    throw new HttpError(403, "Only HSE can set corrective action details.");
  }

  const core = parseCoreFields(input, { partial: false });
  const corrective = parseCorrectiveFields(input, { partial: false });
  const now = nowIso();
  let reportId;

  db.exec("BEGIN");
  try {
    const result = db
      .prepare(
        `INSERT INTO reports (
           report_no, reporter_id, judul, deskripsi, temuan, lokasi_kerja, division,
           severity, incident_at, status, tindakan_perbaikan, pic, due_date,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?)`
      )
      .run(
        null,
        user.id,
        core.judul,
        core.deskripsi,
        core.temuan,
        core.lokasi_kerja,
        core.division,
        core.severity,
        core.incident_at,
        corrective.tindakan_perbaikan,
        corrective.pic,
        corrective.due_date,
        now,
        now
      );
    reportId = Number(result.lastInsertRowid);
    const reportNo = `HSE-${now.slice(0, 4)}-${String(reportId).padStart(4, "0")}`;
    db.prepare("UPDATE reports SET report_no = ? WHERE id = ?").run(reportNo, reportId);
    db.prepare(
      `INSERT INTO report_history (report_id, from_status, to_status, note, changed_by, created_at)
       VALUES (?, NULL, 'submitted', ?, ?, ?)`
    ).run(reportId, "Report submitted", user.id, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return getReport(db, user, reportId);
}

export function updateReport(db, user, id, input = {}) {
  if (user.role === "manager") {
    throw new HttpError(403, "Managers have read-only access.");
  }

  const existing = getReportRow(db, id);
  if (user.role === "worker") {
    if (existing.reporter_id !== user.id) {
      throw new HttpError(403, "You can only edit your own reports.");
    }
    if (existing.status !== "submitted") {
      throw new HttpError(403, "Reports can only be edited by the worker while submitted.");
    }
    if (input.status !== undefined || hasCorrectiveKeys(input)) {
      throw new HttpError(403, "Workers cannot change status or corrective action details.");
    }
  }
  if (input.status !== undefined) {
    throw new HttpError(400, "Use the status endpoint to change report status.");
  }

  const core = parseCoreFields(input, { partial: true });
  const corrective =
    user.role === "hse" ? parseCorrectiveFields(input, { partial: true }) : {};
  const updates = { ...core, ...corrective };
  const fields = Object.keys(updates);

  if (fields.length === 0) {
    throw new HttpError(400, "No valid fields to update.");
  }

  const assignments = fields.map((field) => `${field} = ?`);
  assignments.push("updated_at = ?");
  const params = fields.map((field) => updates[field]);
  params.push(nowIso(), existing.id);

  db.prepare(`UPDATE reports SET ${assignments.join(", ")} WHERE id = ?`).run(...params);
  return getReport(db, user, existing.id);
}

export function changeReportStatus(db, user, id, input = {}) {
  if (user.role !== "hse") {
    throw new HttpError(403, "Only HSE can change report status.");
  }

  const existing = getReportRow(db, id);
  if (typeof input.status !== "string" || !STATUSES.includes(input.status)) {
    throw new HttpError(400, `status must be one of: ${STATUSES.join(", ")}.`);
  }
  if (input.status === existing.status) {
    throw new HttpError(409, `Report is already ${existing.status}.`);
  }
  const allowedNext = STATUS_TRANSITIONS[existing.status] || [];
  if (!allowedNext.includes(input.status)) {
    throw new HttpError(
      409,
      `Cannot move report from ${existing.status} to ${input.status}.`
    );
  }

  let note = "";
  if (input.note !== undefined) {
    note = parseText(input.note, "note", 1000, { allowEmpty: true });
  }
  if (!note) note = `Status changed to ${STATUS_LABELS[input.status]}`;

  const now = nowIso();
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE reports SET status = ?, updated_at = ? WHERE id = ?").run(
      input.status,
      now,
      existing.id
    );
    db.prepare(
      `INSERT INTO report_history (report_id, from_status, to_status, note, changed_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(existing.id, existing.status, input.status, note, user.id, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return getReport(db, user, existing.id);
}

function countGroup(rows, field, allowed) {
  const counts = new Map(allowed.map((value) => [value, 0]));
  for (const row of rows) {
    counts.set(row[field], (counts.get(row[field]) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || allowed.indexOf(a.name) - allowed.indexOf(b.name));
}

export function getDashboard(db, user, rawFilters = {}) {
  const filters = validateFilters({
    division: rawFilters.division,
    temuan: rawFilters.temuan,
    lokasi_kerja: rawFilters.lokasi_kerja,
  });
  const reports = listReports(db, user, filters);

  const totals = {
    total: reports.length,
    open: reports.filter((report) => OPEN_STATUSES.includes(report.status)).length,
    closed: reports.filter((report) => report.status === "closed").length,
    highRisk: reports.filter(
      (report) =>
        OPEN_STATUSES.includes(report.status) &&
        ["High", "Critical"].includes(report.severity)
    ).length,
  };

  const statusCounts = new Map(STATUSES.map((status) => [status, 0]));
  const monthCounts = new Map();
  for (const report of reports) {
    statusCounts.set(report.status, (statusCounts.get(report.status) || 0) + 1);
    const month = report.incident_at.slice(0, 7);
    monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
  }

  const byMonth = [...monthCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({ month, count }));

  const recent = reports.slice(0, 5).map((report) => ({
    id: report.id,
    report_no: report.report_no,
    judul: report.judul,
    temuan: report.temuan,
    lokasi_kerja: report.lokasi_kerja,
    division: report.division,
    severity: report.severity,
    status: report.status,
    reporter_name: report.reporter_name,
    incident_at: report.incident_at,
  }));

  return {
    totals,
    byStatus: STATUSES.map((status) => ({
      name: status,
      label: STATUS_LABELS[status],
      value: statusCounts.get(status) || 0,
    })),
    byTemuan: countGroup(reports, "temuan", TEMUAN),
    byLokasiKerja: countGroup(reports, "lokasi_kerja", LOKASI_KERJA),
    byDivision: countGroup(reports, "division", DIVISIONS),
    byMonth,
    recent,
  };
}

export function getMeta() {
  return {
    temuan: TEMUAN,
    lokasi_kerja: LOKASI_KERJA,
    division: DIVISIONS,
    severity: SEVERITIES,
    statuses: STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
    transitions: STATUS_TRANSITIONS,
    openStatuses: OPEN_STATUSES,
  };
}

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./auth.js";
import { STATUS_LABELS } from "./constants.js";

export const DEMO_PASSWORD = "demo1234";

export const DEMO_USERS = [
  {
    name: "Rina Pratama",
    email: "worker@hse.local",
    role: "worker",
    division: "Operations",
  },
  {
    name: "Budi Santoso",
    email: "hse@hse.local",
    role: "hse",
    division: "HSE",
  },
  {
    name: "Sari Wijaya",
    email: "manager@hse.local",
    role: "manager",
    division: "Operations",
  },
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('worker', 'hse', 'manager')),
  division TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_no TEXT UNIQUE,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  judul TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  temuan TEXT NOT NULL CHECK (temuan IN ('Unsafe Action', 'Unsafe Condition', 'Near Miss', 'Other')),
  lokasi_kerja TEXT NOT NULL CHECK (lokasi_kerja IN ('Fuel Terminal', 'Integrated Terminal', 'Kantor Unit', 'Workshop', 'Warehouse')),
  division TEXT NOT NULL CHECK (division IN ('Operations', 'Maintenance', 'Engineering', 'HSE', 'Administration')),
  severity TEXT NOT NULL CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
  incident_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'in_review', 'action_required', 'closed', 'rejected')),
  tindakan_perbaikan TEXT NOT NULL DEFAULT '',
  pic TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  changed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_reporter ON reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_incident_at ON reports(incident_at);
CREATE INDEX IF NOT EXISTS idx_history_report ON report_history(report_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`;

export function openDatabase(filename) {
  if (filename !== ":memory:") {
    mkdirSync(dirname(filename), { recursive: true });
  }

  const db = new DatabaseSync(filename);
  db.exec("PRAGMA foreign_keys = ON");
  if (filename !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
  }
  db.exec(SCHEMA);
  return db;
}

export function createUser(db, { name, email, password, role, division }) {
  const result = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, role, division, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      name,
      String(email).trim().toLowerCase(),
      hashPassword(password),
      role,
      division,
      new Date().toISOString()
    );
  return Number(result.lastInsertRowid);
}

export function seedUsers(db) {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO users (name, email, password_hash, role, division, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const now = new Date().toISOString();
  for (const user of DEMO_USERS) {
    insert.run(
      user.name,
      user.email,
      hashPassword(DEMO_PASSWORD),
      user.role,
      user.division,
      now
    );
  }
}

const SAMPLE_REPORTS = [
  {
    judul: "Oil spill near loading bay",
    deskripsi:
      "A small oil spill was found near loading bay 2. Absorbent pads were placed immediately and the area was cordoned off.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Fuel Terminal",
    division: "Operations",
    severity: "High",
    monthOffset: 0,
    day: 5,
    status: "action_required",
    pic: "Terminal Supervisor",
  },
  {
    judul: "Grinder guard missing",
    deskripsi:
      "The protective guard on the bench grinder in workshop bay A was missing during use.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Workshop",
    division: "Maintenance",
    severity: "Medium",
    monthOffset: 0,
    day: 12,
    status: "in_review",
  },
  {
    judul: "Forklift near-miss at crossing",
    deskripsi:
      "A forklift approached the pedestrian crossing without slowing down while two workers were crossing.",
    temuan: "Near Miss",
    lokasi_kerja: "Integrated Terminal",
    division: "Operations",
    severity: "Critical",
    monthOffset: 0,
    day: 18,
    status: "submitted",
  },
  {
    judul: "Blocked emergency exit",
    deskripsi:
      "Stacked boxes partially blocked the rear emergency exit of the warehouse.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Warehouse",
    division: "Administration",
    severity: "Low",
    monthOffset: -1,
    day: 22,
    status: "closed",
    pic: "Warehouse Lead",
  },
  {
    judul: "Worker without safety harness",
    deskripsi:
      "A technician was working at height on the tank roof without a connected safety harness.",
    temuan: "Unsafe Action",
    lokasi_kerja: "Fuel Terminal",
    division: "Operations",
    severity: "High",
    monthOffset: -1,
    day: 10,
    status: "closed",
    pic: "Operations Supervisor",
  },
  {
    judul: "Duplicate spill report",
    deskripsi: "This entry repeats an earlier report from the same shift.",
    temuan: "Other",
    lokasi_kerja: "Kantor Unit",
    division: "HSE",
    severity: "Low",
    monthOffset: -1,
    day: 4,
    status: "rejected",
  },
  {
    judul: "Unsecured compressed gas cylinder",
    deskripsi:
      "A compressed gas cylinder was left standing without a chain or bracket in the maintenance bay.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Workshop",
    division: "Maintenance",
    severity: "Medium",
    monthOffset: -2,
    day: 20,
    status: "closed",
    pic: "Maintenance Supervisor",
  },
  {
    judul: "Missing wheel chock during unloading",
    deskripsi:
      "A tanker was being unloaded without wheel chocks in place at the fuel terminal.",
    temuan: "Unsafe Action",
    lokasi_kerja: "Fuel Terminal",
    division: "Operations",
    severity: "High",
    monthOffset: -2,
    day: 8,
    status: "action_required",
    pic: "Loading Bay Lead",
  },
  {
    judul: "Slippery walkway near jetty",
    deskripsi:
      "Algae buildup made the walkway near the jetty slippery after rain.",
    temuan: "Near Miss",
    lokasi_kerja: "Integrated Terminal",
    division: "Operations",
    severity: "Medium",
    monthOffset: -2,
    day: 15,
    status: "in_review",
  },
  {
    judul: "Damaged electrical cable",
    deskripsi:
      "An extension cable with exposed inner wires was found in the warehouse packing area.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Warehouse",
    division: "Administration",
    severity: "Low",
    monthOffset: -3,
    day: 24,
    status: "closed",
    pic: "Warehouse Lead",
  },
  {
    judul: "Eyewash station obstructed",
    deskripsi:
      "Storage shelves were placed in front of the eyewash station in the HSE lab.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Kantor Unit",
    division: "HSE",
    severity: "Medium",
    monthOffset: -3,
    day: 11,
    status: "closed",
    pic: "HSE Coordinator",
  },
  {
    judul: "Smoking in non-smoking area",
    deskripsi:
      "A contractor was seen smoking near the flammable storage area.",
    temuan: "Unsafe Action",
    lokasi_kerja: "Fuel Terminal",
    division: "Operations",
    severity: "Critical",
    monthOffset: -3,
    day: 6,
    status: "closed",
    pic: "Security Lead",
  },
  {
    judul: "Welding screen not used",
    deskripsi:
      "Welding activity was performed without a screen, exposing nearby workers to arc flash.",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Workshop",
    division: "Maintenance",
    severity: "High",
    monthOffset: -4,
    day: 19,
    status: "closed",
    pic: "Maintenance Supervisor",
  },
  {
    judul: "Hand injury while lifting drum",
    deskripsi:
      "A worker pinched a finger while manually lifting a drum without gloves.",
    temuan: "Near Miss",
    lokasi_kerja: "Fuel Terminal",
    division: "Operations",
    severity: "Medium",
    monthOffset: -4,
    day: 9,
    status: "closed",
    pic: "Operations Supervisor",
  },
  {
    judul: "Truck reversing without spotter",
    deskripsi:
      "A delivery truck reversed into the loading area without a spotter present.",
    temuan: "Unsafe Action",
    lokasi_kerja: "Integrated Terminal",
    division: "Operations",
    severity: "High",
    monthOffset: -4,
    day: 3,
    status: "action_required",
    pic: "Logistics Lead",
  },
  {
    judul: "Incomplete toolbox meeting record",
    deskripsi:
      "The toolbox meeting attendance sheet for the engineering team was not signed.",
    temuan: "Other",
    lokasi_kerja: "Kantor Unit",
    division: "Engineering",
    severity: "Low",
    monthOffset: -5,
    day: 14,
    status: "closed",
    pic: "Engineering Lead",
  },
];

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function dateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function statusPath(status) {
  if (status === "submitted") return ["submitted"];
  if (status === "rejected") return ["submitted", "rejected"];
  if (status === "in_review") return ["submitted", "in_review"];
  if (status === "action_required") {
    return ["submitted", "in_review", "action_required"];
  }
  return ["submitted", "in_review", "action_required", "closed"];
}

export function seedSampleReports(db, now = new Date()) {
  const existing = db.prepare("SELECT COUNT(*) AS count FROM reports").get();
  if (Number(existing.count) > 0) return;

  const worker = db
    .prepare("SELECT id FROM users WHERE email = ?")
    .get("worker@hse.local");
  const hse = db.prepare("SELECT id FROM users WHERE email = ?").get("hse@hse.local");
  if (!worker || !hse) return;

  const insertReport = db.prepare(
    `INSERT INTO reports (
       report_no, reporter_id, judul, deskripsi, temuan, lokasi_kerja, division,
       severity, incident_at, status, tindakan_perbaikan, pic, due_date,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const updateReportNo = db.prepare("UPDATE reports SET report_no = ? WHERE id = ?");
  const insertHistory = db.prepare(
    `INSERT INTO report_history (report_id, from_status, to_status, note, changed_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const notes = {
    submitted: "Report submitted",
    in_review: "Assigned for review",
    action_required: "Corrective action requested",
    closed: "Corrective action verified and closed",
    rejected: "Duplicate or insufficient information",
  };

  db.exec("BEGIN");
  try {
    for (const sample of SAMPLE_REPORTS) {
      const incidentAt = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth() + sample.monthOffset,
          sample.day,
          8,
          30
        )
      );
      const createdAt = new Date(incidentAt.getTime() + 2 * 60 * 60 * 1000);
      const path = statusPath(sample.status);
      const hasAction = ["action_required", "closed"].includes(sample.status);
      const closedAt = addDays(createdAt, path.length - 1);
      const dueDate = hasAction ? dateOnly(addDays(createdAt, 14)) : null;
      const actionText = hasAction
        ? `Corrective action assigned to ${sample.pic}: eliminate the hazard and verify effectiveness before closure.`
        : "";

      const result = insertReport.run(
        null,
        worker.id,
        sample.judul,
        sample.deskripsi,
        sample.temuan,
        sample.lokasi_kerja,
        sample.division,
        sample.severity,
        incidentAt.toISOString(),
        sample.status,
        actionText,
        sample.pic || "",
        dueDate,
        createdAt.toISOString(),
        closedAt.toISOString()
      );
      const reportId = Number(result.lastInsertRowid);
      const reportNo = `HSE-${createdAt.getUTCFullYear()}-${String(reportId).padStart(4, "0")}`;
      updateReportNo.run(reportNo, reportId);

      let previous = null;
      let stepTime = createdAt;
      for (const [index, status] of path.entries()) {
        if (index > 0) {
          stepTime = addDays(stepTime, index === 1 ? 1 : 2);
        }
        insertHistory.run(
          reportId,
          previous,
          status,
          notes[status] || STATUS_LABELS[status],
          index === 0 ? worker.id : hse.id,
          stepTime.toISOString()
        );
        previous = status;
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

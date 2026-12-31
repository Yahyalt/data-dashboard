export const STATUS_LABELS = {
  submitted: "Submitted",
  in_review: "In Review",
  action_required: "Action Required",
  closed: "Closed",
  rejected: "Rejected",
};

export const SEVERITY_LABELS = {
  Low: "Low",
  Medium: "Medium",
  High: "High",
  Critical: "Critical",
};

export const ROLE_LABELS = {
  worker: "Worker",
  hse: "HSE",
  manager: "Manager",
};

const MONTHS_SHORT = [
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

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

function isValidDate(date) {
  return date instanceof Date && !Number.isNaN(date.getTime());
}

export function formatDateTime(value) {
  const date = new Date(value);
  if (!isValidDate(date)) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDate(value) {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const [year, month, day] = String(value).split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (!isValidDate(date)) return "—";
    return date.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  const date = new Date(value);
  if (!isValidDate(date)) return "—";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function monthLabel(monthKey) {
  const [year, month] = String(monthKey).split("-").map(Number);
  if (!year || !month || month < 1 || month > 12) return String(monthKey);
  return `${MONTHS_SHORT[month - 1]} ${year}`;
}

export function statusLabel(status) {
  return STATUS_LABELS[status] || String(status || "—");
}

export function severityLabel(severity) {
  return SEVERITY_LABELS[severity] || String(severity || "—");
}

export function roleLabel(role) {
  return ROLE_LABELS[role] || String(role || "—");
}

export function canCreateReport(user) {
  return user?.role === "worker" || user?.role === "hse";
}

export function canEditReport(user, report) {
  if (!user || !report) return false;
  if (user.role === "hse") return true;
  if (user.role === "worker") {
    return report.reporter_id === user.id && report.status === "submitted";
  }
  return false;
}

export function canChangeStatus(user) {
  return user?.role === "hse";
}

export function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function pad(value) {
  return String(value).padStart(2, "0");
}

export function toDateTimeLocal(value) {
  const date = new Date(value);
  if (!isValidDate(date)) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDateTimeLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!isValidDate(date)) return "";
  return date.toISOString();
}

export const ROLES = ["worker", "hse", "manager"];

export const TEMUAN = ["Unsafe Action", "Unsafe Condition", "Near Miss", "Other"];
export const LOKASI_KERJA = [
  "Fuel Terminal",
  "Integrated Terminal",
  "Kantor Unit",
  "Workshop",
  "Warehouse",
];
export const DIVISIONS = [
  "Operations",
  "Maintenance",
  "Engineering",
  "HSE",
  "Administration",
];
export const SEVERITIES = ["Low", "Medium", "High", "Critical"];

export const STATUSES = [
  "submitted",
  "in_review",
  "action_required",
  "closed",
  "rejected",
];

export const STATUS_LABELS = {
  submitted: "Submitted",
  in_review: "In Review",
  action_required: "Action Required",
  closed: "Closed",
  rejected: "Rejected",
};

export const OPEN_STATUSES = ["submitted", "in_review", "action_required"];

export const STATUS_TRANSITIONS = {
  submitted: ["in_review", "rejected"],
  in_review: ["action_required", "closed", "rejected"],
  action_required: ["closed", "in_review"],
  closed: ["in_review"],
  rejected: ["in_review"],
};

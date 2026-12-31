import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canChangeStatus,
  canCreateReport,
  canEditReport,
  escapeHtml,
  formatDate,
  fromDateTimeLocal,
  initials,
  monthLabel,
  roleLabel,
  severityLabel,
  statusLabel,
  toDateTimeLocal,
} from "../src/lib/format.js";

test("escapeHtml escapes markup characters", () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('x')"> & more`),
    "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp; more"
  );
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
});

test("labels and formatting helpers handle known and unknown values", () => {
  assert.equal(statusLabel("in_review"), "In Review");
  assert.equal(statusLabel("action_required"), "Action Required");
  assert.equal(statusLabel("unknown"), "unknown");
  assert.equal(severityLabel("Critical"), "Critical");
  assert.equal(severityLabel(""), "—");
  assert.equal(roleLabel("hse"), "HSE");
  assert.equal(roleLabel("manager"), "Manager");
  assert.equal(monthLabel("2026-10"), "Oct 2026");
  assert.equal(monthLabel("bad"), "bad");
  assert.equal(formatDate("2026-12-20"), "20 Dec 2026");
  assert.equal(formatDate(""), "—");
  assert.equal(initials("Rina Pratama"), "RP");
  assert.equal(initials("Budi"), "B");
  assert.equal(initials(""), "?");
});

test("role permission helpers mirror the spec", () => {
  const worker = { id: 1, role: "worker" };
  const otherWorker = { id: 2, role: "worker" };
  const hse = { id: 3, role: "hse" };
  const manager = { id: 4, role: "manager" };

  const ownSubmitted = { reporter_id: 1, status: "submitted" };
  const ownInReview = { reporter_id: 1, status: "in_review" };
  const hseSubmitted = { reporter_id: 3, status: "submitted" };

  assert.equal(canCreateReport(worker), true);
  assert.equal(canCreateReport(hse), true);
  assert.equal(canCreateReport(manager), false);
  assert.equal(canCreateReport(null), false);

  assert.equal(canEditReport(worker, ownSubmitted), true);
  assert.equal(canEditReport(worker, ownInReview), false);
  assert.equal(canEditReport(otherWorker, ownSubmitted), false);
  assert.equal(canEditReport(hse, ownSubmitted), true);
  assert.equal(canEditReport(hse, hseSubmitted), true);
  assert.equal(canEditReport(manager, ownSubmitted), false);
  assert.equal(canEditReport(worker, null), false);

  assert.equal(canChangeStatus(hse), true);
  assert.equal(canChangeStatus(worker), false);
  assert.equal(canChangeStatus(manager), false);
});

test("datetime-local conversion round-trips a local timestamp", () => {
  const date = new Date(2026, 9, 5, 8, 30, 0, 0);
  const iso = date.toISOString();
  const localValue = toDateTimeLocal(iso);
  assert.equal(localValue, "2026-10-05T08:30");
  assert.equal(fromDateTimeLocal(localValue), iso);
  assert.equal(fromDateTimeLocal(""), "");
  assert.equal(fromDateTimeLocal("not-a-date"), "");
  assert.equal(toDateTimeLocal("not-a-date"), "");
});

import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../src/server.js";

const VALID_REPORT = {
  judul: "Oil leak near loading bay",
  deskripsi: "Oil was found leaking from a valve near loading bay 2.",
  temuan: "Unsafe Condition",
  lokasi_kerja: "Fuel Terminal",
  division: "Operations",
  severity: "High",
  incident_at: "2026-10-05T08:30:00.000Z",
};

async function startTestApp(t, options = {}) {
  const app = createApp({
    dbPath: ":memory:",
    sampleReports: false,
    ...options,
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, base };
}

class Client {
  constructor(base) {
    this.base = base;
    this.cookie = "";
  }

  async request(path, { method = "GET", body, headers = {} } = {}) {
    const requestHeaders = { ...headers };
    if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
    if (this.cookie) requestHeaders.Cookie = this.cookie;

    const response = await fetch(this.base + path, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const setCookie = response.headers.get("set-cookie");
    if (setCookie) {
      const pair = setCookie.split(";")[0];
      this.cookie = pair.endsWith("=") ? "" : pair;
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: response.status, data, headers: response.headers };
  }

  login(email, password = "demo1234") {
    return this.request("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
  }

  createReport(overrides = {}) {
    return this.request("/api/reports", {
      method: "POST",
      body: { ...VALID_REPORT, ...overrides },
    });
  }
}

async function loggedInClient(base, email) {
  const client = new Client(base);
  const response = await client.login(email);
  assert.equal(response.status, 200);
  return client;
}

test("health check, authentication, sessions, and logout", async (t) => {
  const { base } = await startTestApp(t);
  const client = new Client(base);

  const health = await client.request("/api/health");
  assert.equal(health.status, 200);
  assert.deepEqual(health.data, { status: "ok" });

  assert.equal((await client.request("/api/reports")).status, 401);
  assert.equal((await client.request("/api/auth/me")).status, 401);

  const badLogin = await client.login("worker@hse.local", "wrong-password");
  assert.equal(badLogin.status, 401);
  assert.match(badLogin.data.error, /invalid/i);

  const login = await client.login("worker@hse.local");
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, "worker");
  assert.equal(login.data.user.name, "Rina Pratama");
  assert.equal(login.data.user.password_hash, undefined);
  const setCookie = login.headers.get("set-cookie");
  assert.match(setCookie, /hse_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  const oldCookie = client.cookie;
  const me = await client.request("/api/auth/me");
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, "worker@hse.local");

  const logout = await client.request("/api/auth/logout", { method: "POST" });
  assert.equal(logout.status, 204);
  assert.equal(client.cookie, "");
  assert.equal((await client.request("/api/auth/me")).status, 401);

  const reused = await client.request("/api/auth/me", {
    headers: { Cookie: oldCookie },
  });
  assert.equal(reused.status, 401);
});

test("worker report creation validates input and starts as submitted", async (t) => {
  const { base } = await startTestApp(t);
  const worker = await loggedInClient(base, "worker@hse.local");

  const missing = await worker.request("/api/reports", { method: "POST", body: {} });
  assert.equal(missing.status, 400);
  assert.match(missing.data.error, /judul/);

  const badTemuan = await worker.createReport({ temuan: "Explosion" });
  assert.equal(badTemuan.status, 400);
  assert.match(badTemuan.data.error, /temuan/);

  const badLocation = await worker.createReport({ lokasi_kerja: "Moon" });
  assert.equal(badLocation.status, 400);
  assert.match(badLocation.data.error, /lokasi_kerja/);

  const badDivision = await worker.createReport({ division: "Marketing" });
  assert.equal(badDivision.status, 400);
  assert.match(badDivision.data.error, /division/);

  const badDate = await worker.createReport({ incident_at: "not-a-date" });
  assert.equal(badDate.status, 400);
  assert.match(badDate.data.error, /incident_at/);

  const forcedStatus = await worker.createReport({ status: "closed" });
  assert.equal(forcedStatus.status, 400);

  const workerCorrective = await worker.createReport({ pic: "Someone" });
  assert.equal(workerCorrective.status, 403);

  const created = await worker.createReport();
  assert.equal(created.status, 201);
  const report = created.data.report;
  assert.match(report.report_no, /^HSE-\d{4}-0001$/);
  assert.equal(report.status, "submitted");
  assert.equal(report.reporter_name, "Rina Pratama");
  assert.equal(report.reporter_id, created.data.report.reporter_id);
  assert.equal(report.pic, "");
  assert.equal(report.due_date, null);
  assert.equal(report.history.length, 1);
  assert.equal(report.history[0].from_status, null);
  assert.equal(report.history[0].to_status, "submitted");
  assert.equal(report.history[0].changed_by_name, "Rina Pratama");

  const hse = await loggedInClient(base, "hse@hse.local");
  const hseCreated = await hse.createReport({
    pic: "Maintenance Lead",
    due_date: "2026-12-20",
    tindakan_perbaikan: "Replace the valve seal.",
  });
  assert.equal(hseCreated.status, 201);
  assert.equal(hseCreated.data.report.pic, "Maintenance Lead");
  assert.equal(hseCreated.data.report.due_date, "2026-12-20");
  assert.equal(hseCreated.data.report.tindakan_perbaikan, "Replace the valve seal.");

  const badDueDate = await hse.createReport({ due_date: "2026-02-30" });
  assert.equal(badDueDate.status, 400);
  assert.match(badDueDate.data.error, /due_date/);
});

test("role permissions: workers see own reports, managers are read-only, HSE is unrestricted", async (t) => {
  const { base } = await startTestApp(t);
  const worker = await loggedInClient(base, "worker@hse.local");
  const hse = await loggedInClient(base, "hse@hse.local");
  const manager = await loggedInClient(base, "manager@hse.local");

  const workerReport = (await worker.createReport()).data.report;
  const hseReport = (await hse.createReport({ judul: "HSE office finding" })).data.report;

  const workerList = await worker.request("/api/reports");
  assert.equal(workerList.status, 200);
  assert.deepEqual(
    workerList.data.reports.map((report) => report.id),
    [workerReport.id]
  );

  assert.equal((await worker.request(`/api/reports/${hseReport.id}`)).status, 403);
  assert.equal(
    (await worker.request(`/api/reports/${hseReport.id}`, {
      method: "PATCH",
      body: { judul: "Hijacked" },
    })).status,
    403
  );

  const workerEdit = await worker.request(`/api/reports/${workerReport.id}`, {
    method: "PATCH",
    body: { judul: "Updated oil leak title" },
  });
  assert.equal(workerEdit.status, 200);
  assert.equal(workerEdit.data.report.judul, "Updated oil leak title");

  assert.equal(
    (await worker.request(`/api/reports/${workerReport.id}`, {
      method: "PATCH",
      body: { status: "closed" },
    })).status,
    403
  );
  assert.equal(
    (await worker.request(`/api/reports/${workerReport.id}`, {
      method: "PATCH",
      body: { pic: "Worker" },
    })).status,
    403
  );
  assert.equal(
    (await worker.request(`/api/reports/${workerReport.id}/status`, {
      method: "POST",
      body: { status: "in_review" },
    })).status,
    403
  );

  const managerList = await manager.request("/api/reports");
  assert.equal(managerList.status, 200);
  assert.equal(managerList.data.reports.length, 2);
  assert.equal((await manager.request(`/api/reports/${workerReport.id}`)).status, 200);
  assert.equal((await manager.request("/api/dashboard")).status, 200);

  assert.equal((await manager.createReport()).status, 403);
  assert.equal(
    (await manager.request(`/api/reports/${workerReport.id}`, {
      method: "PATCH",
      body: { judul: "Manager edit" },
    })).status,
    403
  );
  assert.equal(
    (await manager.request(`/api/reports/${workerReport.id}/status`, {
      method: "POST",
      body: { status: "in_review" },
    })).status,
    403
  );

  const review = await hse.request(`/api/reports/${workerReport.id}/status`, {
    method: "POST",
    body: { status: "in_review" },
  });
  assert.equal(review.status, 200);

  assert.equal((await worker.request(`/api/reports/${workerReport.id}`)).status, 200);
  assert.equal(
    (await worker.request(`/api/reports/${workerReport.id}`, {
      method: "PATCH",
      body: { judul: "Too late" },
    })).status,
    403
  );

  const hseEditWorker = await hse.request(`/api/reports/${workerReport.id}`, {
    method: "PATCH",
    body: {
      severity: "Critical",
      tindakan_perbaikan: "Replace valve and inspect loading bay.",
      pic: "Terminal Supervisor",
      due_date: "2026-12-31",
    },
  });
  assert.equal(hseEditWorker.status, 200);
  assert.equal(hseEditWorker.data.report.severity, "Critical");
  assert.equal(hseEditWorker.data.report.pic, "Terminal Supervisor");
  assert.equal(hseEditWorker.data.report.tindakan_perbaikan, "Replace valve and inspect loading bay.");
});

test("HSE status workflow enforces transitions and records history notes", async (t) => {
  const { base } = await startTestApp(t);
  const worker = await loggedInClient(base, "worker@hse.local");
  const hse = await loggedInClient(base, "hse@hse.local");
  const report = (await worker.createReport()).data.report;

  const url = `/api/reports/${report.id}/status`;
  const invalidJump = await hse.request(url, {
    method: "POST",
    body: { status: "action_required" },
  });
  assert.equal(invalidJump.status, 409);

  const invalidValue = await hse.request(url, {
    method: "POST",
    body: { status: "done" },
  });
  assert.equal(invalidValue.status, 400);

  const sameStatus = await hse.request(url, {
    method: "POST",
    body: { status: "submitted" },
  });
  assert.equal(sameStatus.status, 409);

  const review = await hse.request(url, {
    method: "POST",
    body: { status: "in_review", note: "Triage started" },
  });
  assert.equal(review.status, 200);
  assert.equal(review.data.report.status, "in_review");
  assert.equal(review.data.report.history.at(-1).note, "Triage started");
  assert.equal(review.data.report.history.at(-1).from_status, "submitted");
  assert.equal(review.data.report.history.at(-1).to_status, "in_review");
  assert.equal(review.data.report.history.at(-1).changed_by_name, "Budi Santoso");

  const action = await hse.request(url, {
    method: "POST",
    body: { status: "action_required" },
  });
  assert.equal(action.status, 200);
  assert.equal(action.data.report.history.at(-1).note, "Status changed to Action Required");

  const closed = await hse.request(url, {
    method: "POST",
    body: { status: "closed", note: "Fixed and verified" },
  });
  assert.equal(closed.status, 200);
  assert.equal(closed.data.report.status, "closed");

  const invalidFromClosed = await hse.request(url, {
    method: "POST",
    body: { status: "action_required" },
  });
  assert.equal(invalidFromClosed.status, 409);

  const reopened = await hse.request(url, {
    method: "POST",
    body: { status: "in_review", note: "Reopened for follow-up" },
  });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.data.report.history.length, 5);
  assert.deepEqual(
    reopened.data.report.history.map((entry) => entry.to_status),
    ["submitted", "in_review", "action_required", "closed", "in_review"]
  );

  const rejectedReport = (await worker.createReport()).data.report;
  const reject = await hse.request(`/api/reports/${rejectedReport.id}/status`, {
    method: "POST",
    body: { status: "rejected", note: "Duplicate" },
  });
  assert.equal(reject.status, 200);
  const reopenRejected = await hse.request(
    `/api/reports/${rejectedReport.id}/status`,
    { method: "POST", body: { status: "in_review" } }
  );
  assert.equal(reopenRejected.status, 200);
  assert.equal(reopenRejected.data.report.status, "in_review");

  const statusInPatch = await hse.request(`/api/reports/${report.id}`, {
    method: "PATCH",
    body: { status: "closed" },
  });
  assert.equal(statusInPatch.status, 400);

  const emptyPatch = await hse.request(`/api/reports/${report.id}`, {
    method: "PATCH",
    body: {},
  });
  assert.equal(emptyPatch.status, 400);

  const missing = await hse.request("/api/reports/9999");
  assert.equal(missing.status, 404);
});

test("filters and dashboard are role-scoped and aggregate by Temuan, Lokasi kerja, Division, status, and month", async (t) => {
  const { base } = await startTestApp(t);
  const worker = await loggedInClient(base, "worker@hse.local");
  const hse = await loggedInClient(base, "hse@hse.local");
  const manager = await loggedInClient(base, "manager@hse.local");

  const r1 = (
    await worker.createReport({
      judul: "Valve leak at loading bay",
      temuan: "Unsafe Action",
      lokasi_kerja: "Fuel Terminal",
      division: "Operations",
      severity: "High",
      incident_at: "2026-10-05T08:00:00.000Z",
    })
  ).data.report;
  await worker.createReport({
    judul: "Missing machine guard",
    temuan: "Unsafe Condition",
    lokasi_kerja: "Workshop",
    division: "Maintenance",
    severity: "Low",
    incident_at: "2026-11-12T08:00:00.000Z",
  });
  await worker.createReport({
    judul: "Forklift near miss",
    temuan: "Near Miss",
    lokasi_kerja: "Fuel Terminal",
    division: "Operations",
    severity: "Medium",
    incident_at: "2026-12-18T08:00:00.000Z",
  });
  const hseReport = (
    await hse.createReport({
      judul: "HSE paperwork gap",
      temuan: "Other",
      lokasi_kerja: "Kantor Unit",
      division: "HSE",
      severity: "Critical",
      incident_at: "2026-12-02T08:00:00.000Z",
    })
  ).data.report;

  const workerDash = (await worker.request("/api/dashboard")).data.dashboard;
  assert.deepEqual(workerDash.totals, {
    total: 3,
    open: 3,
    closed: 0,
    highRisk: 1,
  });
  assert.equal(workerDash.recent.length, 3);
  assert.equal(workerDash.recent.some((report) => report.id === hseReport.id), false);
  assert.deepEqual(
    workerDash.byStatus.map((entry) => [entry.name, entry.value]),
    [
      ["submitted", 3],
      ["in_review", 0],
      ["action_required", 0],
      ["closed", 0],
      ["rejected", 0],
    ]
  );
  const temuanCounts = Object.fromEntries(
    workerDash.byTemuan.map((entry) => [entry.name, entry.value])
  );
  assert.equal(temuanCounts["Unsafe Action"], 1);
  assert.equal(temuanCounts["Unsafe Condition"], 1);
  assert.equal(temuanCounts["Near Miss"], 1);
  assert.equal(temuanCounts.Other, 0);
  const locationCounts = Object.fromEntries(
    workerDash.byLokasiKerja.map((entry) => [entry.name, entry.value])
  );
  assert.equal(locationCounts["Fuel Terminal"], 2);
  assert.equal(locationCounts.Workshop, 1);
  assert.equal(locationCounts.Warehouse, 0);
  const divisionCounts = Object.fromEntries(
    workerDash.byDivision.map((entry) => [entry.name, entry.value])
  );
  assert.equal(divisionCounts.Operations, 2);
  assert.equal(divisionCounts.Maintenance, 1);
  assert.deepEqual(workerDash.byMonth, [
    { month: "2026-10", count: 1 },
    { month: "2026-11", count: 1 },
    { month: "2026-12", count: 1 },
  ]);

  const managerDash = (await manager.request("/api/dashboard")).data.dashboard;
  assert.equal(managerDash.totals.total, 4);
  assert.equal(managerDash.totals.highRisk, 2);
  assert.equal(managerDash.recent.length, 4);
  assert.equal(
    managerDash.byStatus.reduce((sum, entry) => sum + entry.value, 0),
    managerDash.totals.total
  );
  assert.equal(
    managerDash.byTemuan.reduce((sum, entry) => sum + entry.value, 0),
    managerDash.totals.total
  );
  assert.equal(
    managerDash.byDivision.reduce((sum, entry) => sum + entry.value, 0),
    managerDash.totals.total
  );

  const filteredDash = (
    await manager.request("/api/dashboard?division=Operations")
  ).data.dashboard;
  assert.equal(filteredDash.totals.total, 2);
  assert.equal(filteredDash.totals.open, 2);
  assert.equal(filteredDash.totals.highRisk, 1);

  const locationDash = (
    await manager.request("/api/dashboard?lokasi_kerja=Fuel+Terminal")
  ).data.dashboard;
  assert.equal(locationDash.totals.total, 2);

  const temuanDash = (
    await manager.request("/api/dashboard?temuan=Unsafe+Condition")
  ).data.dashboard;
  assert.equal(temuanDash.totals.total, 1);

  assert.equal(
    (await manager.request("/api/dashboard?division=Unknown")).status,
    400
  );

  const listByDivision = await worker.request("/api/reports?division=Operations");
  assert.equal(listByDivision.data.reports.length, 2);
  const listByTemuan = await worker.request(
    "/api/reports?temuan=Unsafe+Action&status=submitted"
  );
  assert.equal(listByTemuan.data.reports.length, 1);
  assert.equal(listByTemuan.data.reports[0].id, r1.id);

  const search = await manager.request("/api/reports?q=guard");
  assert.equal(search.data.reports.length, 1);
  assert.match(search.data.reports[0].judul, /guard/);

  const managerHseOnly = await manager.request("/api/reports?division=HSE");
  assert.equal(managerHseOnly.data.reports.length, 1);

  await hse.request(`/api/reports/${r1.id}/status`, {
    method: "POST",
    body: { status: "in_review" },
  });
  await hse.request(`/api/reports/${r1.id}/status`, {
    method: "POST",
    body: { status: "closed" },
  });
  const updatedDash = (await worker.request("/api/dashboard")).data.dashboard;
  assert.equal(updatedDash.totals.open, 2);
  assert.equal(updatedDash.totals.closed, 1);
  assert.equal(updatedDash.totals.highRisk, 0);
});

test("seed data provides demo users and a populated dashboard", async (t) => {
  const { base } = await startTestApp(t, { sampleReports: true });
  const manager = await loggedInClient(base, "manager@hse.local");
  const worker = await loggedInClient(base, "worker@hse.local");

  const managerDash = (await manager.request("/api/dashboard")).data.dashboard;
  const workerDash = (await worker.request("/api/dashboard")).data.dashboard;
  assert.ok(managerDash.totals.total >= 16);
  assert.equal(workerDash.totals.total, managerDash.totals.total);
  assert.ok(managerDash.totals.open > 0);
  assert.ok(managerDash.totals.closed > 0);
  assert.ok(managerDash.byMonth.length >= 5);
  assert.ok(managerDash.byTemuan.every((entry) => entry.value >= 0));
  assert.equal(
    managerDash.byLokasiKerja.reduce((sum, entry) => sum + entry.value, 0),
    managerDash.totals.total
  );
  assert.ok(managerDash.recent.length <= 5);

  const reports = (await manager.request("/api/reports")).data.reports;
  const withHistory = await manager.request(`/api/reports/${reports[0].id}`);
  assert.equal(withHistory.status, 200);
  assert.ok(withHistory.data.report.history.length >= 1);
});

test("production static serving handles assets, SPA fallback, CSP, and traversal protection", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "hse-static-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "public");
  await mkdir(join(dir, "assets"), { recursive: true });
  await writeFile(join(dir, "index.html"), "<!doctype html><title>HSE</title>");
  await writeFile(join(dir, "assets", "app.js"), "console.log('ok');");
  await writeFile(join(root, "outside.txt"), "outside");

  const { base } = await startTestApp(t, { staticDir: dir });

  const index = await fetch(`${base}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-type"), /text\/html/);
  assert.match(index.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(await index.text(), "<!doctype html><title>HSE</title>");

  const asset = await fetch(`${base}/assets/app.js`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get("content-type"), /javascript/);
  assert.match(asset.headers.get("cache-control"), /immutable/);

  const fallback = await fetch(`${base}/reports/123`);
  assert.equal(fallback.status, 200);
  assert.match(await fallback.text(), /<title>HSE<\/title>/);

  const head = await fetch(`${base}/assets/app.js`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");

  const traversal = await fetch(`${base}/..%2foutside.txt`);
  assert.equal(traversal.status, 403);

  const missing = await fetch(`${base}/assets/missing.js`);
  assert.equal(missing.status, 404);
});

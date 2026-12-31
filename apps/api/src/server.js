import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SESSION_TTL_MS,
  createSession,
  deleteSession,
  getSessionUser,
  readSessionToken,
  sessionCookie,
  verifyPassword,
} from "./auth.js";
import { openDatabase, seedSampleReports, seedUsers } from "./db.js";
import { HttpError } from "./errors.js";
import {
  changeReportStatus,
  createReport,
  getDashboard,
  getMeta,
  getReport,
  listReports,
  updateReport,
} from "./reports.js";

const MAX_BODY_BYTES = 1024 * 1024;

const DEFAULT_DB_PATH = resolve(
  fileURLToPath(new URL("../../../data/hse.sqlite", import.meta.url))
);
const DEFAULT_STATIC_DIR = resolve(
  fileURLToPath(new URL("../../web/dist/", import.meta.url))
);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function setCommonHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function sendNoContent(res, extraHeaders = {}) {
  res.writeHead(204, { "Cache-Control": "no-store", ...extraHeaders });
  res.end();
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, "Request body is too large.");
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};

  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  return parsed;
}

function firstQueryParam(searchParams, key) {
  const value = searchParams.get(key);
  return value === null ? undefined : value;
}

function allowMethods(req, methods) {
  if (!methods.includes(req.method)) {
    throw new HttpError(405, `Method not allowed. Use ${methods.join(", ")}.`);
  }
}

async function serveStatic(req, res, pathname, staticDir) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new HttpError(405, "Method not allowed.");
  }

  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, "Invalid URL.");
  }
  if (rel === "/") rel = "/index.html";

  const base = resolve(staticDir);
  let target = resolve(base, `.${rel}`);
  if (target !== base && !target.startsWith(base + sep)) {
    throw new HttpError(403, "Forbidden.");
  }

  let filePath = target;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = resolve(filePath, "index.html");
  } catch {
    if (extname(rel) === "") {
      filePath = resolve(base, "index.html");
    }
  }

  let content;
  try {
    content = await readFile(filePath);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found. Build the web app with `pnpm build` first.");
    return;
  }

  const ext = extname(filePath).toLowerCase();
  const fileName = filePath.slice(base.length).replaceAll("\\", "/");
  const cacheControl = fileName.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : "no-cache";

  const headers = {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Content-Length": content.length,
    "Cache-Control": cacheControl,
  };
  if (ext === ".html") {
    headers["Content-Security-Policy"] =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; " +
      "worker-src 'self'; manifest-src 'self'; base-uri 'self'; frame-ancestors 'none'";
  }
  res.writeHead(200, headers);
  res.end(req.method === "HEAD" ? undefined : content);
}

async function handleReportRoutes(req, res, pathname, url, db, user) {
  if (pathname === "/api/reports") {
    allowMethods(req, ["GET", "POST"]);
    if (req.method === "GET") {
      const filters = {
        status: firstQueryParam(url.searchParams, "status"),
        temuan: firstQueryParam(url.searchParams, "temuan"),
        division: firstQueryParam(url.searchParams, "division"),
        lokasi_kerja: firstQueryParam(url.searchParams, "lokasi_kerja"),
        q: firstQueryParam(url.searchParams, "q"),
      };
      const reports = listReports(db, user, filters);
      sendJson(res, 200, { reports });
      return true;
    }
    const body = await readJsonBody(req);
    const report = createReport(db, user, body);
    sendJson(res, 201, { report });
    return true;
  }

  const statusMatch = pathname.match(/^\/api\/reports\/(\d+)\/status$/);
  if (statusMatch) {
    allowMethods(req, ["POST"]);
    const body = await readJsonBody(req);
    const report = changeReportStatus(db, user, statusMatch[1], body);
    sendJson(res, 200, { report });
    return true;
  }

  const detailMatch = pathname.match(/^\/api\/reports\/(\d+)$/);
  if (detailMatch) {
    allowMethods(req, ["GET", "PATCH"]);
    if (req.method === "GET") {
      const report = getReport(db, user, detailMatch[1]);
      sendJson(res, 200, { report });
      return true;
    }
    const body = await readJsonBody(req);
    const report = updateReport(db, user, detailMatch[1], body);
    sendJson(res, 200, { report });
    return true;
  }

  return false;
}

function createRequestHandler({ db, staticDir, cookieSecure }) {
  return async function handleRequest(req, res) {
    try {
      setCommonHeaders(res);
      const url = new URL(req.url || "/", "http://localhost");
      const pathname = url.pathname;

      if (pathname === "/api/health") {
        allowMethods(req, ["GET"]);
        db.prepare("SELECT 1").get();
        sendJson(res, 200, { status: "ok" });
        return;
      }

      if (pathname === "/api/auth/login") {
        allowMethods(req, ["POST"]);
        const body = await readJsonBody(req);
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        if (!email || !password) {
          throw new HttpError(400, "Email and password are required.");
        }
        const row = db
          .prepare(
            "SELECT id, name, email, role, division, password_hash FROM users WHERE email = ?"
          )
          .get(email);
        if (!row || !verifyPassword(password, row.password_hash)) {
          throw new HttpError(401, "Invalid email or password.");
        }
        const session = createSession(db, row.id);
        sendJson(
          res,
          200,
          {
            user: {
              id: Number(row.id),
              name: row.name,
              email: row.email,
              role: row.role,
              division: row.division,
            },
          },
          {
            "Set-Cookie": sessionCookie(session.token, {
              maxAgeSeconds: Math.floor(SESSION_TTL_MS / 1000),
              secure: cookieSecure,
            }),
          }
        );
        return;
      }

      if (pathname === "/api/auth/logout") {
        allowMethods(req, ["POST"]);
        deleteSession(db, readSessionToken(req));
        sendNoContent(res, {
          "Set-Cookie": sessionCookie("", { maxAgeSeconds: 0, secure: cookieSecure }),
        });
        return;
      }

      const token = readSessionToken(req);
      const user = getSessionUser(db, token);

      if (pathname === "/api/auth/me") {
        allowMethods(req, ["GET"]);
        if (!user) throw new HttpError(401, "Authentication required.");
        sendJson(res, 200, { user });
        return;
      }

      if (pathname.startsWith("/api/")) {
        const isKnownApi =
          pathname === "/api/meta" ||
          pathname === "/api/dashboard" ||
          pathname === "/api/reports" ||
          /^\/api\/reports\/\d+(\/status)?$/.test(pathname);

        if (!isKnownApi) throw new HttpError(404, "Not found.");
        if (!user) throw new HttpError(401, "Authentication required.");

        if (pathname === "/api/meta") {
          allowMethods(req, ["GET"]);
          sendJson(res, 200, getMeta());
          return;
        }

        if (pathname === "/api/dashboard") {
          allowMethods(req, ["GET"]);
          const dashboard = getDashboard(db, user, {
            division: firstQueryParam(url.searchParams, "division"),
            temuan: firstQueryParam(url.searchParams, "temuan"),
            lokasi_kerja: firstQueryParam(url.searchParams, "lokasi_kerja"),
          });
          sendJson(res, 200, { dashboard });
          return;
        }

        await handleReportRoutes(req, res, pathname, url, db, user);
        return;
      }

      await serveStatic(req, res, pathname, staticDir);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      console.error(error);
      sendJson(res, 500, { error: "Internal server error." });
    }
  };
}

export function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.DB_PATH || DEFAULT_DB_PATH;
  const staticDir = options.staticDir || process.env.STATIC_DIR || DEFAULT_STATIC_DIR;
  const sampleReports = options.sampleReports ?? true;
  const cookieSecure =
    options.cookieSecure ?? process.env.COOKIE_SECURE === "true";

  const db = openDatabase(dbPath);
  seedUsers(db);
  if (sampleReports) seedSampleReports(db);

  const handler = createRequestHandler({ db, staticDir, cookieSecure });
  const server = createServer((req, res) => {
    handler(req, res);
  });

  return {
    server,
    db,
    close() {
      return new Promise((resolveClose, rejectClose) => {
        if (!server.listening) {
          db.close();
          resolveClose();
          return;
        }
        server.close((error) => {
          if (error) {
            rejectClose(error);
          } else {
            db.close();
            resolveClose();
          }
        });
        server.closeAllConnections?.();
      });
    },
  };
}


/*
=========================================================
  TRIGUARD IoT - CLOUDFLARE WORKER
  Detect. Monitor. Protect.
=========================================================

Required Cloudflare secrets:
  SUPABASE_URL
  SUPABASE_SECRET_KEY
  PROJECT_ID
  PROJECT_PASSWORD
  OWNER_ID
  OWNER_PASSWORD
  TOKEN_SECRET
  RESEND_API_KEY

Required Cloudflare variables:
  DEVICE_ID
  ALLOWED_ORIGIN
  OWNER_EMAILS
  RESEND_FROM
  OWNER_DASHBOARD_URL

API routes:
  POST  /api/auth/request
  GET   /api/auth/status
  POST  /api/owner/login
  GET   /api/owner/requests
  POST  /api/owner/requests/approve
  POST  /api/owner/requests/deny
  POST  /api/telemetry
  GET   /api/devices
  GET   /api/dashboard
  GET   /api/history
  GET   /api/alerts
  PATCH /api/settings
  POST  /api/commands
=========================================================
*/

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class HTTPError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    const allowedOrigins = (env.ALLOWED_ORIGIN || "")
      .split(",")
      .map(value => value.trim())
      .filter(Boolean);

    const corsOrigin = allowedOrigins.includes(origin)
      ? origin
      : "";

    const corsHeaders = {
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Device-ID, X-Device-Key, X-Request-Secret",
      "Access-Control-Allow-Credentials": "true",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    // Serve frontend assets.
    if (!url.pathname.startsWith("/api/")) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return json(
        { success: false, error: "Website assets are unavailable." },
        404,
        corsHeaders
      );
    }

    try {
      requireConfiguration(env);

      const path = url.pathname;
      const method = request.method;
      let result;

      // PUBLIC ACCESS REQUEST
      if (path === "/api/auth/request" && method === "POST") {
        result = await createAccessRequest(request, env);
      }

      else if (path === "/api/auth/status" && method === "GET") {
        result = await checkAccessStatus(request, url, env);
      }

      // OWNER AUTHENTICATION
      else if (path === "/api/owner/login" && method === "POST") {
        result = await ownerLogin(request, env);
      }
      // OWNER - VIEW PENDING REQUESTS
else if (
    path === "/api/owner/requests" &&
    method === "GET"
) {
    await requireOwner(request, env);
    result = await getPendingRequests(env);
}

     // OWNER - VIEW APPROVED USERS
else if (
    path === "/api/owner/users" &&
    method === "GET"
) {
    await requireOwner(request, env);
    result = await getApprovedUsers(env);
}

// OWNER - REMOVE APPROVED USER
else if (
    path === "/api/owner/users/remove" &&
    method === "POST"
) {
    await requireOwner(request, env);
    result = await removeApprovedUser(request, env);
}

      else if (
        path === "/api/owner/requests/approve" &&
        method === "POST"
      ) {
        await requireOwner(request, env);
        result = await reviewRequest(request, env, "approved");
      }

      else if (
        path === "/api/owner/requests/deny" &&
        method === "POST"
      ) {
        await requireOwner(request, env);
        result = await reviewRequest(request, env, "denied");
      }

      // ESP32 TELEMETRY
      else if (path === "/api/telemetry" && method === "POST") {
        result = await receiveTelemetry(request, env);
      }

      // AUTHENTICATED PROJECT USER ROUTES
      else {
        await requireProjectUser(request, env);

        if (path === "/api/devices" && method === "GET") {
          result = await getDevices(env);
        }

        else if (path === "/api/dashboard" && method === "GET") {
          result = await getDashboard(url, env);
        }

        else if (path === "/api/history" && method === "GET") {
          result = await getHistory(url, env);
        }

        else if (path === "/api/alerts" && method === "GET") {
          result = await getAlerts(url, env);
        }

        else if (path === "/api/settings" && method === "PATCH") {
          result = await updateSettings(request, env);
        }

        else if (path === "/api/commands" && method === "POST") {
          result = await updateSettings(request, env);
        }

        else {
          throw new HTTPError("API route not found.", 404);
        }
      }

      return json(result, 200, corsHeaders);

    } catch (error) {
      const status = error instanceof HTTPError
        ? error.status
        : 500;

      if (status === 500) {
        console.error("TriGuard Worker error:", error);
      }

      return json(
        {
          success: false,
          error: status === 500
            ? "An internal server error occurred."
            : error.message
        },
        status,
        corsHeaders
      );
    }
  }
};


// ========================================================
// CONFIGURATION
// ========================================================

function requireConfiguration(env) {
  const required = [
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "TOKEN_SECRET"
  ];

  const missing = required.filter(key => !env[key]);

  if (missing.length || !env.DEVICE_ID) {
    throw new HTTPError(
      "Worker configuration is incomplete.",
      500
    );
  }
}


// ========================================================
// GENERAL HELPERS
// ========================================================

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

async function readBody(request) {
  try {
    const body = await request.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error();
    }

    return body;
  } catch {
    throw new HTTPError("Invalid JSON request.", 400);
  }
}

function base64url(bytes) {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64url(value) {
  try {
    const base64 = value
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded =
      base64 + "=".repeat((4 - base64.length % 4) % 4);

    const binary = atob(padded);

    return Uint8Array.from(
      binary,
      character => character.charCodeAt(0)
    );
  } catch {
    throw new HTTPError("Unauthorized", 401);
  }
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }

  const left = encoder.encode(a);
  const right = encoder.encode(b);

  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i++) {
    difference |=
      (left[i] || 0) ^ (right[i] || 0);
  }

  return difference === 0;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(value)
  );

  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

function getDeviceId(env) {
  return env.DEVICE_ID;
}

function requireDeviceId(value, env) {
  if (!value || value !== getDeviceId(env)) {
    throw new HTTPError("Device not found.", 404);
  }

  return value;
}


// ========================================================
// SIGNED SESSION TOKENS
// ========================================================

async function signToken(payload, env) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.TOKEN_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const encodedPayload = base64url(
    encoder.encode(JSON.stringify(payload))
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(encodedPayload)
  );

  return encodedPayload + "." +
    base64url(new Uint8Array(signature));
}

async function verifyToken(token, env) {
  if (!token || typeof token !== "string") {
    throw new HTTPError("Unauthorized", 401);
  }

  const parts = token.split(".");

  if (parts.length !== 2) {
    throw new HTTPError("Unauthorized", 401);
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.TOKEN_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  let valid = false;

  try {
    valid = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64url(parts[1]),
      encoder.encode(parts[0])
    );
  } catch {
    valid = false;
  }

  if (!valid) {
    throw new HTTPError("Unauthorized", 401);
  }

  let payload;

  try {
    payload = JSON.parse(
      decoder.decode(decodeBase64url(parts[0]))
    );
  } catch {
    throw new HTTPError("Unauthorized", 401);
  }

  if (
    !payload.exp ||
    payload.exp < Math.floor(Date.now() / 1000)
  ) {
    throw new HTTPError("Unauthorized", 401);
  }

  return payload;
}

function bearerToken(request) {
  const header = request.headers.get("Authorization") || "";

  return header.startsWith("Bearer ")
    ? header.slice(7)
    : "";
}

async function requireOwner(request, env) {
  const payload = await verifyToken(
    bearerToken(request),
    env
  );

  if (payload.role !== "owner") {
    throw new HTTPError("Forbidden", 403);
  }

  return payload;
}

async function requireProjectUser(request, env) {

    const payload = await verifyToken(
        bearerToken(request),
        env
    );

    // Allow authenticated owners to access monitoring APIs.
    if (payload.role === "owner") {
        return payload;
    }

    // Normal project-user authentication.
    if (
        payload.role !== "user" ||
        !payload.request_id
    ) {
        throw new HTTPError("Forbidden", 403);
    }

    const rows = await supabase(
        "access_requests?id=eq." +
        encodeURIComponent(payload.request_id) +
        "&select=id,status,expires_at",
        {
            method: "GET"
        },
        env
    );

    if (!rows || !rows.length) {
        throw new HTTPError("Unauthorized", 401);
    }

    const access = rows[0];

    if (
        access.status !== "approved" ||
        !access.expires_at ||
        new Date(access.expires_at).getTime() <= Date.now()
    ) {
        throw new HTTPError("Unauthorized", 401);
    }

    return payload;
}


// ========================================================
// SUPABASE REST API
// ========================================================

async function supabase(path, options = {}, env) {
  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, "");

  const response = await fetch(
    baseUrl + "/rest/v1/" + path,
    {
      ...options,
      headers: {
        "apikey": env.SUPABASE_SECRET_KEY,
        "Authorization": "Bearer " + env.SUPABASE_SECRET_KEY,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    }
  );

  const responseText = await response.text();

  let data = null;

  try {
    data = responseText ? JSON.parse(responseText) : null;
  } catch {
    data = responseText;
  }

  if (!response.ok) {
    console.error("Supabase error:", response.status, data);

    throw new HTTPError(
      "Database operation failed.",
      500
    );
  }

  return data;
}


// ========================================================
// ACCESS REQUEST - CREATE
// ========================================================


async function createAccessRequest(request, env) {
  if (!env.PROJECT_ID || !env.PROJECT_PASSWORD) {
    throw new HTTPError(
      "Project login is not configured.",
      500
    );
  }

  const body = await readBody(request);

  const fullName = String(body.fullName || "").trim();
  const projectId = String(body.projectId || "");
  const password = String(body.password || "");
console.log("Received full name:", JSON.stringify(body.fullName));
  if (fullName.length < 2 || fullName.length > 100) {
    throw new HTTPError(
      "Please enter your full name (2–100 characters).",
      400
    );
  }

  if (
    !constantTimeEqual(projectId, env.PROJECT_ID) ||
    !constantTimeEqual(password, env.PROJECT_PASSWORD)
  ) {
    throw new HTTPError(
      "Invalid Project ID or Password.",
      401
    );
  }

  const randomBytes = crypto.getRandomValues(
    new Uint8Array(32)
  );

  const pollSecret = base64url(randomBytes);
  const pollSecretHash = await sha256Hex(pollSecret);

  const userAgent =
    request.headers.get("User-Agent") || "Unknown";

  const ip =
    request.headers.get("CF-Connecting-IP") || "Unavailable";

  const rows = await supabase(
    "access_requests?select=id,status,requested_at,expires_at,full_name",
    {
      method: "POST",
      headers: {
        "Prefer": "return=representation"
      },
      body: JSON.stringify({
        full_name: fullName,
        status: "pending",
        user_agent: userAgent,
        poll_secret_hash: pollSecretHash
      })
    },
    env
  );

  if (!rows || !rows.length) {
    throw new HTTPError(
      "Could not create the access request.",
      500
    );
  }

  const accessRequest = rows[0];

  const emailSent = await sendOwnerNotification(
    accessRequest,
    ip,
    userAgent,
    env
  );

  return {
    success: true,
    message: "Your access request is waiting for owner approval.",
    request_id: accessRequest.id,
    poll_secret: pollSecret,
    status: "pending",
    email_notification_sent: emailSent
  };
}



// ========================================================
// ACCESS REQUEST - CHECK STATUS
// ========================================================

async function checkAccessStatus(request, url, env) {
  const requestId = url.searchParams.get("request_id");
  const pollSecret =
    request.headers.get("X-Request-Secret") || "";

  if (!requestId || !pollSecret) {
    throw new HTTPError(
      "Request verification details are required.",
      400
    );
  }

  const rows = await supabase(
    "access_requests?id=eq." +
      encodeURIComponent(requestId) +
      "&select=id,status,expires_at,poll_secret_hash",
    { method: "GET" },
    env
  );

  if (!rows || !rows.length) {
    throw new HTTPError("Not found", 404);
  }

  const item = rows[0];

  const submittedHash = await sha256Hex(pollSecret);

  if (
    !item.poll_secret_hash ||
    !constantTimeEqual(
      submittedHash,
      item.poll_secret_hash
    )
  ) {
    throw new HTTPError("Unauthorized", 401);
  }

  if (
    item.status === "pending" &&
    new Date(item.expires_at).getTime() <= Date.now()
  ) {
    await supabase(
      "access_requests?id=eq." +
        encodeURIComponent(requestId) +
        "&status=eq.pending",
      {
        method: "PATCH",
        body: JSON.stringify({ status: "expired" })
      },
      env
    );

    return {
      success: true,
      status: "expired"
    };
  }

  if (item.status === "approved") {
    const token = await signToken({
      role: "user",
      request_id: item.id,
      exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60
    }, env);

    return {
      success: true,
      status: "approved",
      token,
      expires_in: 28800
    };
  }

  return {
    success: true,
    status: item.status
  };
}


// ========================================================
// OWNER LOGIN
// ========================================================

async function ownerLogin(request, env) {
  if (!env.OWNER_ID || !env.OWNER_PASSWORD) {
    throw new HTTPError(
      "Owner login is not configured.",
      500
    );
  }

  const body = await readBody(request);

  if (
    !constantTimeEqual(body.ownerId, env.OWNER_ID) ||
    !constantTimeEqual(body.password, env.OWNER_PASSWORD)
  ) {
    throw new HTTPError(
      "Invalid owner credentials.",
      401
    );
  }

  const token = await signToken({
    role: "owner",
    exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60
  }, env);

  return {
    success: true,
    message: "Owner login successful.",
    token,
    expires_in: 28800
  };
}


// ========================================================
// OWNER - VIEW PENDING REQUESTS
// ========================================================


async function getPendingRequests(env) {
  const rows = await supabase(
    "access_requests?status=eq.pending" +
      "&expires_at=gt." +
      encodeURIComponent(new Date().toISOString()) +
      "&select=id,full_name,status,user_agent,requested_at,expires_at" +
      "&order=requested_at.desc",
    { method: "GET" },
    env
  );

  return {
    success: true,
    requests: rows || []
  };
}
// ========================================================
// OWNER - VIEW ALL APPROVED USERS
// ========================================================

async function getApprovedUsers(env) {

    const rows = await supabase(
        "access_requests?status=eq.approved" +
        "&select=id,full_name,status,requested_at,reviewed_at,expires_at" +
        "&order=reviewed_at.desc",
        {
            method: "GET"
        },
        env
    );

    return {
        success: true,
        users: rows || []
    };
}


// ========================================================
// OWNER - REMOVE APPROVED USER
// ========================================================

async function removeApprovedUser(request, env) {

    const body = await readBody(request);

    if (!body.request_id) {
        throw new HTTPError(
            "User request ID is required.",
            400
        );
    }

    const rows = await supabase(
        "access_requests?id=eq." +
        encodeURIComponent(body.request_id) +
        "&status=eq.approved" +
        "&select=id,full_name,status",
        {
            method: "PATCH",

            headers: {
                "Prefer": "return=representation"
            },

            body: JSON.stringify({
                status: "revoked",
                reviewed_at: new Date().toISOString()
            })
        },
        env
    );

    if (!rows || !rows.length) {
        throw new HTTPError(
            "Approved user not found or already removed.",
            404
        );
    }

    return {
        success: true,
        message: rows[0].full_name +
            " has been removed successfully.",
        user: rows[0]
    };
}

// ========================================================
// OWNER - APPROVE OR DENY REQUEST
// ========================================================

async function reviewRequest(request, env, status) {
  const body = await readBody(request);

  if (!body.request_id) {
    throw new HTTPError(
      "Request ID is required.",
      400
    );
  }

  const rows = await supabase(
    "access_requests?id=eq." +
      encodeURIComponent(body.request_id) +
      "&status=eq.pending" +
      "&expires_at=gt." +
      encodeURIComponent(new Date().toISOString()) +
      "&select=id,status",
    {
      method: "PATCH",
      headers: {
        "Prefer": "return=representation"
      },
      body: JSON.stringify({
        status,
        reviewed_at: new Date().toISOString(),
        ...(status === "approved"
          ? {
              expires_at: new Date(
                Date.now() + 8 * 60 * 60 * 1000
              ).toISOString()
            }
          : {})
      })
    },
    env
  );

  if (!rows || !rows.length) {
    throw new HTTPError(
      "Request not found, expired, or already reviewed.",
      404
    );
  }

  return {
    success: true,
    message: "Access request " + status + ".",
    request: rows[0]
  };
}


// ========================================================
// RESEND - OWNER EMAIL NOTIFICATION
// ========================================================

async function sendOwnerNotification(
  item,
  ip,
  userAgent,
  env
) {
  if (
    !env.RESEND_API_KEY ||
    !env.RESEND_FROM ||
    !env.OWNER_EMAILS
  ) {
    console.warn("Owner email notification is not configured.");
    return false;
  }

  const recipients = env.OWNER_EMAILS
    .split(",")
    .map(email => email.trim())
    .filter(Boolean);

  if (!recipients.length) {
    return false;
  }

  const dashboardLink = env.OWNER_DASHBOARD_URL || "";

  let safeDashboardLink = "";

  try {
    const parsed = new URL(dashboardLink);

    if (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:"
    ) {
      safeDashboardLink = parsed.href;
    }
  } catch {
    safeDashboardLink = "";
  }

  const linkHtml = safeDashboardLink
    ? `<p><a href="${escapeHtml(safeDashboardLink)}">Open TriGuard Owner Dashboard</a></p>`
    : "";

  const emailBody = `
    <div style="font-family:Arial,sans-serif;color:#202938">
      <h2>TriGuard IoT - New Access Request</h2>
      <p>A user has requested access to your monitoring dashboard.</p>
      <p><strong>Request ID:</strong> ${escapeHtml(item.id)}</p>
      <p><strong>Requester Name:</strong> ${escapeHtml(item.full_name || "Not provided")}</p>
      <p><strong>Request time:</strong> ${escapeHtml(item.requested_at)}</p>
      <p><strong>IP address:</strong> ${escapeHtml(ip)}</p>
      <p><strong>Browser:</strong> ${escapeHtml(userAgent)}</p>
      <p><strong>Status:</strong> Pending owner approval</p>
      ${linkHtml}
      <p>Sign in to the owner dashboard to approve or deny this request.</p>
      <p>TriGuard IoT — Detect. Monitor. Protect.</p>
    </div>
  `;

  try {
    const response = await fetch(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + env.RESEND_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: env.RESEND_FROM,
          to: recipients,
          subject: "TriGuard IoT - New Access Request",
          html: emailBody
        })
      }
    );

    if (!response.ok) {
      console.error(
        "Resend notification failed:",
        response.status,
        await response.text()
      );

      return false;
    }

    return true;

  } catch (error) {
    console.error("Resend request error:", error);
    return false;
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]
  );
}


// ========================================================
// ESP32 - RECEIVE SENSOR TELEMETRY
// ========================================================

async function receiveTelemetry(request, env) {
  const deviceId = request.headers.get("X-Device-ID");
  const deviceKey = request.headers.get("X-Device-Key");

  if (!deviceId || !deviceKey) {
    throw new HTTPError(
      "Device credentials are required.",
      401
    );
  }

  requireDeviceId(deviceId, env);

  const data = await readBody(request);

  const result = await supabase(
    "rpc/device_telemetry",
    {
      method: "POST",
      body: JSON.stringify({
        p_device_id: deviceId,
        p_device_key: deviceKey,
        p_data: data
      })
    },
    env
  );

  return result;
}


// ========================================================
// DEVICE DATA
// ========================================================

async function getDevices(env) {
  const deviceId = getDeviceId(env);

  const rows = await supabase(
    "devices?id=eq." +
      encodeURIComponent(deviceId) +
      "&select=id,created_at",
    { method: "GET" },
    env
  );

  return {
    success: true,
    devices: rows || []
  };
}

async function getDashboard(url, env) {
  const deviceId = requireDeviceId(
    url.searchParams.get("device_id") || getDeviceId(env),
    env
  );

  const readings = await supabase(
    "readings?device_id=eq." +
      encodeURIComponent(deviceId) +
      "&select=*&order=created_at.desc&limit=50",
    { method: "GET" },
    env
  );

  const settings = await supabase(
    "device_settings?device_id=eq." +
      encodeURIComponent(deviceId) +
      "&select=*",
    { method: "GET" },
    env
  );

  const latest = readings?.[0] || null;
  const chronologicalReadings = [...(readings || [])].reverse();

  return {
    success: true,
    latest,
    reading: latest,
    readings: chronologicalReadings,
    settings: settings?.[0] || null
  };
}

async function getHistory(url, env) {
  const deviceId = requireDeviceId(
    url.searchParams.get("device_id") || getDeviceId(env),
    env
  );

  const requestedLimit = Number(
    url.searchParams.get("limit") || 50
  );

  const limit = Math.min(
    Math.max(
      Number.isFinite(requestedLimit) ? requestedLimit : 50,
      1
    ),
    200
  );

  let query =
    "readings?device_id=eq." +
    encodeURIComponent(deviceId) +
    "&select=*&order=created_at.desc&limit=" + limit;

  const date = url.searchParams.get("date");

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const start = new Date(date + "T00:00:00.000Z");
    const end = new Date(start.getTime() + 86400000);

    query =
      "readings?device_id=eq." +
      encodeURIComponent(deviceId) +
      "&created_at=gte." +
      encodeURIComponent(start.toISOString()) +
      "&created_at=lt." +
      encodeURIComponent(end.toISOString()) +
      "&select=*&order=created_at.desc&limit=" + limit;
  }

  const rows = await supabase(
    query,
    { method: "GET" },
    env
  );

  return {
    success: true,
    readings: rows || [],
    history: rows || []
  };
}

async function getAlerts(url, env) {
  const deviceId = requireDeviceId(
    url.searchParams.get("device_id") || getDeviceId(env),
    env
  );

  const rows = await supabase(
    "alerts?device_id=eq." +
      encodeURIComponent(deviceId) +
      "&select=*&order=created_at.desc&limit=100",
    { method: "GET" },
    env
  );

  return {
    success: true,
    alerts: rows || []
  };
}


// ========================================================
// UPDATE DEVICE SETTINGS
// ========================================================

async function updateSettings(request, env) {
  const body = await readBody(request);

  const deviceId = requireDeviceId(
    body.device_id || getDeviceId(env),
    env
  );

  const update = {
    device_id: deviceId,
    updated_at: new Date().toISOString()
  };

  if (body.fan_mode !== undefined) {
    if (
      !["AUTO", "MANUAL_ON", "MANUAL_OFF"].includes(
        body.fan_mode
      )
    ) {
      throw new HTTPError(
        "Invalid fan mode.",
        400
      );
    }

    update.fan_mode = body.fan_mode;
  }

  if (body.monitoring !== undefined) {
    if (typeof body.monitoring !== "boolean") {
      throw new HTTPError(
        "Monitoring must be true or false.",
        400
      );
    }

    update.monitoring = body.monitoring;
  }

  if (
    update.fan_mode === undefined &&
    update.monitoring === undefined
  ) {
    throw new HTTPError(
      "No valid settings were provided.",
      400
    );
  }

  // Upsert creates the settings row if it does not exist.
  const rows = await supabase(
    "device_settings?on_conflict=device_id&select=*",
    {
      method: "POST",
      headers: {
        "Prefer": "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify(update)
    },
    env
  );

  return {
    success: true,
    message: "Device settings updated.",
    settings: rows?.[0] || null
  };
}

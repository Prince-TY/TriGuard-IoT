
/*
====================================================
 FIREGUARD IoT - CLOUDFLARE WORKER
====================================================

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
  ALLOWED_ORIGIN
  OWNER_EMAILS
  RESEND_FROM
  OWNER_DASHBOARD_URL

Routes:
  POST /api/auth/request
  GET  /api/auth/status
  POST /api/owner/login
  GET  /api/owner/requests
  POST /api/owner/requests/approve
  POST /api/owner/requests/deny
  POST /api/telemetry
  GET  /api/devices
  GET  /api/dashboard
  GET  /api/history
  GET  /api/alerts
  PATCH /api/settings
====================================================
*/

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export default {
  async fetch(request, env) {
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
        "Content-Type, Authorization, X-Device-ID, X-Device-Key",
      "Access-Control-Allow-Credentials": "true",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    try {
      if (!env.SUPABASE_URL ||
          !env.SUPABASE_SECRET_KEY ||
          !env.TOKEN_SECRET) {
        throw new Error("Required Worker configuration is missing.");
      }

      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method;

      let result;

      // --------------------------------------------
      // USER REQUESTS ACCESS
      // --------------------------------------------

      if (path === "/api/auth/request" && method === "POST") {
        result = await createAccessRequest(request, env);
      }

      // --------------------------------------------
      // CHECK ACCESS REQUEST STATUS
      // --------------------------------------------

      else if (path === "/api/auth/status" && method === "GET") {
        result = await checkAccessStatus(url, env);
      }

      // --------------------------------------------
      // OWNER LOGIN
      // --------------------------------------------

      else if (path === "/api/owner/login" && method === "POST") {
        result = await ownerLogin(request, env);
      }

      // --------------------------------------------
      // OWNER: VIEW PENDING REQUESTS
      // --------------------------------------------

      else if (path === "/api/owner/requests" && method === "GET") {
        await requireOwner(request, env);
        result = await getPendingRequests(env);
      }

      // --------------------------------------------
      // OWNER: APPROVE REQUEST
      // --------------------------------------------

      else if (
        path === "/api/owner/requests/approve" &&
        method === "POST"
      ) {
        await requireOwner(request, env);
        result = await reviewRequest(request, env, "approved");
      }

      // --------------------------------------------
      // OWNER: DENY REQUEST
      // --------------------------------------------

      else if (
        path === "/api/owner/requests/deny" &&
        method === "POST"
      ) {
        await requireOwner(request, env);
        result = await reviewRequest(request, env, "denied");
      }

      // --------------------------------------------
      // ESP32 TELEMETRY
      // --------------------------------------------

      else if (path === "/api/telemetry" && method === "POST") {
        result = await receiveTelemetry(request, env);
      }

      // --------------------------------------------
      // USER DASHBOARD ROUTES
      // --------------------------------------------

      else if (path.startsWith("/api/")) {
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

        else {
          return json({ error: "API route not found." }, 404, corsHeaders);
        }
      }

      else {
        return json({ error: "Route not found." }, 404, corsHeaders);
      }

      return json(result, 200, corsHeaders);

    } catch (error) {
      const message = error.message || "Internal server error.";

      const status =
        message === "Unauthorized" ? 401 :
        message === "Forbidden" ? 403 :
        message === "Not found" ? 404 :
        message === "Request expired" ? 410 :
        500;

      return json(
        { success: false, error: message },
        status,
        corsHeaders
      );
    }
  }
};


// ==================================================
// COMMON HELPERS
// ==================================================

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    throw new Error("Invalid JSON request.");
  }
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }

  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);

  for (let i = 0; i < length; i++) {
    difference |=
      (a.charCodeAt(i % (a.length || 1)) || 0) ^
      (b.charCodeAt(i % (b.length || 1)) || 0);
  }

  return difference === 0;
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
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);

  return Uint8Array.from(binary, char => char.charCodeAt(0));
}


// ==================================================
// SIGNED ACCESS TOKENS
// ==================================================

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
    throw new Error("Unauthorized");
  }

  const parts = token.split(".");

  if (parts.length !== 2) {
    throw new Error("Unauthorized");
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.TOKEN_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    decodeBase64url(parts[1]),
    encoder.encode(parts[0])
  );

  if (!valid) {
    throw new Error("Unauthorized");
  }

  let payload;

  try {
    payload = JSON.parse(
      decoder.decode(decodeBase64url(parts[0]))
    );
  } catch {
    throw new Error("Unauthorized");
  }

  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Unauthorized");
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
  const payload = await verifyToken(bearerToken(request), env);

  if (payload.role !== "owner") {
    throw new Error("Forbidden");
  }

  return payload;
}

async function requireProjectUser(request, env) {
  const payload = await verifyToken(bearerToken(request), env);

  if (payload.role !== "user") {
    throw new Error("Forbidden");
  }

  return payload;
}


// ==================================================
// SUPABASE REST API
// ==================================================

async function supabase(path, options, env) {
  const response = await fetch(
    env.SUPABASE_URL.replace(/\/$/, "") +
    "/rest/v1/" + path,
    {
      ...options,
      headers: {
        "apikey": env.SUPABASE_SECRET_KEY,
        "Authorization": "Bearer " + env.SUPABASE_SECRET_KEY,
        "Content-Type": "application/json",
        ...(options?.headers || {})
      }
    }
  );

  const text = await response.text();

  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    throw new Error(
      "Database request failed: " +
      (data?.message || response.statusText)
    );
  }

  return data;
}


// ==================================================
// 1. SHARED PROJECT LOGIN - CREATE REQUEST
// ==================================================

async function createAccessRequest(request, env) {
  const body = await readBody(request);

  if (
    !safeEqual(body.projectId, env.PROJECT_ID) ||
    !safeEqual(body.password, env.PROJECT_PASSWORD)
  ) {
    throw new Error("Invalid Project ID or Password.");
  }

  const userAgent =
    request.headers.get("User-Agent") || "Unknown";

  const ip =
    request.headers.get("CF-Connecting-IP") || "Unavailable";

  const rows = await supabase(
    "access_requests?select=id,status,requested_at,expires_at",
    {
      method: "POST",
      headers: {
        "Prefer": "return=representation"
      },
      body: JSON.stringify({
        status: "pending",
        user_agent: userAgent
      })
    },
    env
  );

  if (!rows || !rows.length) {
    throw new Error("Could not create access request.");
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
    status: "pending",
    email_notification_sent: emailSent
  };
}


// ==================================================
// 2. CHECK REQUEST STATUS
// ==================================================

async function checkAccessStatus(url, env) {
  const requestId = url.searchParams.get("request_id");

  if (!requestId) {
    throw new Error("Request ID is required.");
  }

  const rows = await supabase(
    "access_requests?id=eq." +
    encodeURIComponent(requestId) +
    "&select=id,status,expires_at",
    { method: "GET" },
    env
  );

  if (!rows || !rows.length) {
    throw new Error("Not found");
  }

  const item = rows[0];

  if (
    item.status === "pending" &&
    new Date(item.expires_at).getTime() < Date.now()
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


// ==================================================
// 3. OWNER LOGIN
// ==================================================

async function ownerLogin(request, env) {
  const body = await readBody(request);

  if (
    !safeEqual(body.ownerId, env.OWNER_ID) ||
    !safeEqual(body.password, env.OWNER_PASSWORD)
  ) {
    throw new Error("Invalid owner credentials.");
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


// ==================================================
// 4. OWNER: GET PENDING REQUESTS
// ==================================================

async function getPendingRequests(env) {
  const rows = await supabase(
    "access_requests?status=eq.pending" +
    "&expires_at=gt." + encodeURIComponent(new Date().toISOString()) +
    "&select=id,status,user_agent,requested_at,expires_at" +
    "&order=requested_at.desc",
    { method: "GET" },
    env
  );

  return {
    success: true,
    requests: rows || []
  };
}


// ==================================================
// 5. OWNER: APPROVE OR DENY
// ==================================================

async function reviewRequest(request, env, status) {
  const body = await readBody(request);

  if (!body.request_id) {
    throw new Error("Request ID is required.");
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
        reviewed_at: new Date().toISOString()
      })
    },
    env
  );

  if (!rows || !rows.length) {
    throw new Error("Request not found, expired, or already reviewed.");
  }

  return {
    success: true,
    message: "Access request " + status + ".",
    request: rows[0]
  };
}


// ==================================================
// 6. RESEND EMAIL NOTIFICATION
// ==================================================

async function sendOwnerNotification(item, ip, userAgent, env) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) {
    return false;
  }

  const recipients = (env.OWNER_EMAILS || "")
    .split(",")
    .map(email => email.trim())
    .filter(Boolean);

  if (!recipients.length) {
    return false;
  }

  const dashboardLink = env.OWNER_DASHBOARD_URL || "";

  const emailBody = `
    <h2>FireGuard IoT - Access Request</h2>
    <p>A user has requested access to your FireGuard dashboard.</p>
    <p><strong>Request ID:</strong> ${item.id}</p>
    <p><strong>Request time:</strong> ${item.requested_at}</p>
    <p><strong>IP address:</strong> ${ip}</p>
    <p><strong>Browser:</strong> ${escapeHtml(userAgent)}</p>
    <p><strong>Status:</strong> Pending your approval</p>
    <p>
      <a href="${escapeHtml(dashboardLink)}">
        Open FireGuard Owner Dashboard
      </a>
    </p>
    <p>Sign in to the owner dashboard to approve or deny this request.</p>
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
          subject: "FireGuard IoT - New Access Request",
          html: emailBody
        })
      }
    );

    return response.ok;
  } catch {
    return false;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}


// ==================================================
// 7. ESP32 TELEMETRY
// ==================================================

async function receiveTelemetry(request, env) {
  const deviceId = request.headers.get("X-Device-ID");
  const deviceKey = request.headers.get("X-Device-Key");

  if (!deviceId || !deviceKey) {
    throw new Error("Device credentials are required.");
  }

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


// ==================================================
// 8. DEVICE DATA
// ==================================================

async function getDevices(env) {
  const rows = await supabase(
    "devices?select=id,created_at&order=created_at.desc",
    { method: "GET" },
    env
  );

  return {
    success: true,
    devices: rows || []
  };
}

async function getDashboard(url, env) {
  const deviceId = url.searchParams.get("device_id");

  if (!deviceId) {
    throw new Error("Device ID is required.");
  }

  const readings = await supabase(
    "readings?device_id=eq." +
    encodeURIComponent(deviceId) +
    "&select=*&order=created_at.desc&limit=1",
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

  return {
    success: true,
    reading: readings?.[0] || null,
    settings: settings?.[0] || null
  };
}

async function getHistory(url, env) {
  const deviceId = url.searchParams.get("device_id");

  if (!deviceId) {
    throw new Error("Device ID is required.");
  }

  const requestedLimit = Number(url.searchParams.get("limit") || 50);
  const limit = Math.min(Math.max(requestedLimit, 1), 200);

  const rows = await supabase(
    "readings?device_id=eq." +
    encodeURIComponent(deviceId) +
    "&select=*&order=created_at.desc&limit=" + limit,
    { method: "GET" },
    env
  );

  return {
    success: true,
    history: rows || []
  };
}

async function getAlerts(url, env) {
  const deviceId = url.searchParams.get("device_id");

  if (!deviceId) {
    throw new Error("Device ID is required.");
  }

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


// ==================================================
// 9. UPDATE DEVICE SETTINGS
// ==================================================

async function updateSettings(request, env) {
  const body = await readBody(request);

  if (!body.device_id) {
    throw new Error("Device ID is required.");
  }

  const update = {};

  if (["AUTO", "MANUAL_ON", "MANUAL_OFF"].includes(body.fan_mode)) {
    update.fan_mode = body.fan_mode;
  }

  if (typeof body.monitoring === "boolean") {
    update.monitoring = body.monitoring;
  }

  if (!Object.keys(update).length) {
    throw new Error("No valid settings were provided.");
  }

  update.updated_at = new Date().toISOString();

  const rows = await supabase(
    "device_settings?device_id=eq." +
    encodeURIComponent(body.device_id) +
    "&select=*",
    {
      method: "PATCH",
      headers: {
        "Prefer": "return=representation"
      },
      body: JSON.stringify(update)
    },
    env
  );

  return {
    success: true,
    settings: rows?.[0] || null
  };
}

// Fetch API client with structured HTTP status handling (401, 409, 429) and Vietnamese error messages.

let unauthorizedCallback = null;

export function onUnauthorized(cb) {
  unauthorizedCallback = cb;
}

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

async function requestJson(url, options = {}, { skipAuthRedirect = false } = {}) {
  const headers = {
    Accept: "application/json",
    ...(options.headers || {}),
  };
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  let resp;
  try {
    resp = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers,
    });
  } catch {
    throw new ApiError("Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.", 0);
  }

  let data = null;
  const contentType = resp.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      data = await resp.json();
    } catch {
      data = null;
    }
  }

  if (resp.status === 401 && !skipAuthRedirect && typeof unauthorizedCallback === "function") {
    unauthorizedCallback();
  }

  if (!resp.ok) {
    const msg = (data && data.error) || `Yêu cầu không thành công (HTTP ${resp.status}).`;
    throw new ApiError(msg, resp.status, data);
  }

  return data;
}

export function apiGet(url, opts = {}) {
  return requestJson(url, { method: "GET" }, opts);
}

export function apiPost(url, body = {}, opts = {}) {
  return requestJson(url, { method: "POST", body: JSON.stringify(body) }, opts);
}

export function apiPatch(url, body = {}, opts = {}) {
  return requestJson(url, { method: "PATCH", body: JSON.stringify(body) }, opts);
}

export function apiDelete(url, opts = {}) {
  return requestJson(url, { method: "DELETE" }, opts);
}

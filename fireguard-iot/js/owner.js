
const API_URL =
    "https://triguard-iot.prinxedenmark74.workers.dev";

const OWNER_TOKEN_KEY = "triguard_owner_token";

const loginSection =
    document.getElementById("ownerLogin");

const dashboardSection =
    document.getElementById("ownerDashboard");

const loginForm =
    document.getElementById("ownerLoginForm");

const loginMessage =
    document.getElementById("ownerLoginMessage");

const dashboardMessage =
    document.getElementById("dashboardMessage");

const requestsList =
    document.getElementById("requestsList");

const requestCount =
    document.getElementById("requestCount");

const loginButton =
    document.getElementById("ownerLoginButton");

const refreshButton =
    document.getElementById("refreshButton");

const logoutButton =
    document.getElementById("logoutButton");


// =====================================
// API REQUEST
// =====================================

async function apiRequest(path, options = {}) {

    const token =
        localStorage.getItem(OWNER_TOKEN_KEY);

    const response = await fetch(
        API_URL + path,
        {
            ...options,

            headers: {
                "Content-Type": "application/json",

                ...(token
                    ? {
                        "Authorization": "Bearer " + token
                    }
                    : {}),

                ...(options.headers || {})
            }
        }
    );

    let data;

    try {
        data = await response.json();
    } catch {
        throw new Error(
            "Invalid server response."
        );
    }

    if (!response.ok) {

        if (response.status === 401 ||
            response.status === 403) {

            localStorage.removeItem(OWNER_TOKEN_KEY);

            showLogin();

        }

        throw new Error(
            data.error || "Request failed."
        );
    }

    return data;
}


// =====================================
// DISPLAY MESSAGES
// =====================================

function showMessage(element, message, type) {

    element.textContent = message;

    element.className = "message " + type;
}


// =====================================
// SHOW LOGIN
// =====================================

function showLogin() {

    loginSection.hidden = false;

    dashboardSection.hidden = true;

}


// =====================================
// SHOW DASHBOARD
// =====================================

function showDashboard() {

    loginSection.hidden = true;

    dashboardSection.hidden = false;

}


// =====================================
// OWNER LOGIN
// =====================================

loginForm.addEventListener(
    "submit",
    async function(event) {

        event.preventDefault();

        loginButton.disabled = true;

        loginButton.textContent = "Signing in...";

        loginMessage.className = "message";

        try {

            const ownerId =
                document.getElementById("ownerId").value.trim();

            const password =
                document.getElementById("ownerPassword").value;

            const data = await apiRequest(
                "/api/owner/login",
                {
                    method: "POST",

                    body: JSON.stringify({
                        ownerId: ownerId,
                        password: password
                    })
                }
            );

            if (!data.token) {

                throw new Error(
                    "Owner token was not returned."
                );

            }

            localStorage.setItem(
                OWNER_TOKEN_KEY,
                data.token
            );

            document.getElementById(
                "ownerPassword"
            ).value = "";

            showDashboard();

            await loadRequests();

        } catch(error) {

            showMessage(
                loginMessage,
                error.message,
                "error"
            );

        } finally {

            loginButton.disabled = false;

            loginButton.textContent = "Sign In";

        }

    }
);


// =====================================
// LOAD PENDING REQUESTS
// =====================================

async function loadRequests() {

    requestsList.innerHTML = `
        <div class="empty">
            Loading requests...
        </div>
    `;

    refreshButton.disabled = true;

    try {

        const data = await apiRequest(
            "/api/owner/requests",
            {
                method: "GET"
            }
        );

        const requests = data.requests || [];

        requestCount.textContent =
            requests.length;

        if (requests.length === 0) {

            requestsList.innerHTML = `
                <div class="empty">
                    No pending access requests.
                </div>
            `;

            showMessage(
                dashboardMessage,
                "Your dashboard is up to date.",
                "success"
            );

            return;

        }

        dashboardMessage.className = "message";

        requestsList.innerHTML = "";

        requests.forEach(function(request) {

            const card =
                document.createElement("div");

            card.className = "request-card";

            const requestId =
                document.createElement("p");

            requestId.innerHTML =
                "<strong>Request ID:</strong> ";

            requestId.appendChild(
                document.createTextNode(request.id || "--")
            );

            const status =
                document.createElement("p");

            status.innerHTML =
                "<strong>Status:</strong> Pending";

            const requestTime =
                document.createElement("p");

            requestTime.innerHTML =
                "<strong>Requested:</strong> ";

            requestTime.appendChild(
                document.createTextNode(
                    request.requested_at
                        ? new Date(
                            request.requested_at
                        ).toLocaleString()
                        : "--"
                )
            );

            const expiry =
                document.createElement("p");

            expiry.innerHTML =
                "<strong>Expires:</strong> ";

            expiry.appendChild(
                document.createTextNode(
                    request.expires_at
                        ? new Date(
                            request.expires_at
                        ).toLocaleString()
                        : "--"
                )
            );

            const browser =
                document.createElement("p");

            browser.innerHTML =
                "<strong>Browser:</strong> ";

            browser.appendChild(
                document.createTextNode(
                    request.user_agent || "Not available"
                )
            );

            const actions =
                document.createElement("div");

            actions.className = "request-actions";

            const approveButton =
                document.createElement("button");

            approveButton.className = "primary";

            approveButton.textContent = "Approve";

            approveButton.addEventListener(
                "click",
                function() {
                    reviewRequest(
                        request.id,
                        "approve",
                        approveButton,
                        denyButton
                    );
                }
            );

            const denyButton =
                document.createElement("button");

            denyButton.className = "danger";

            denyButton.textContent = "Deny";

            denyButton.addEventListener(
                "click",
                function() {
                    reviewRequest(
                        request.id,
                        "deny",
                        approveButton,
                        denyButton
                    );
                }
            );

            actions.append(
                approveButton,
                denyButton
            );

            card.append(
                requestId,
                status,
                requestTime,
                expiry,
                browser,
                actions
            );

            requestsList.appendChild(card);

        });

        showMessage(
            dashboardMessage,
            requests.length + " pending request(s) found.",
            "info"
        );

    } catch(error) {

        showMessage(
            dashboardMessage,
            error.message,
            "error"
        );

        requestsList.innerHTML = `
            <div class="empty">
                Unable to load requests.
            </div>
        `;

    } finally {

        refreshButton.disabled = false;

    }

}


// =====================================
// APPROVE OR DENY REQUEST
// =====================================

async function reviewRequest(
    requestId,
    action,
    approveButton,
    denyButton
) {

    const actionText =
        action === "approve" ? "approve" : "deny";

    if (!confirm(
        "Are you sure you want to " +
        actionText +
        " this access request?"
    )) {
        return;
    }

    approveButton.disabled = true;

    denyButton.disabled = true;

    try {

        const endpoint =
            action === "approve"
                ? "/api/owner/requests/approve"
                : "/api/owner/requests/deny";

        const data = await apiRequest(
            endpoint,
            {
                method: "POST",

                body: JSON.stringify({
                    request_id: requestId
                })
            }
        );

        showMessage(
            dashboardMessage,
            data.message ||
                "Access request " + actionText + "d successfully.",
            "success"
        );

        await loadRequests();

    } catch(error) {

        showMessage(
            dashboardMessage,
            error.message,
            "error"
        );

        approveButton.disabled = false;

        denyButton.disabled = false;

    }

}


// =====================================
// REFRESH REQUESTS
// =====================================

refreshButton.addEventListener(
    "click",
    loadRequests
);


// =====================================
// LOGOUT
// =====================================

logoutButton.addEventListener(
    "click",
    function() {

        localStorage.removeItem(
            OWNER_TOKEN_KEY
        );

        showLogin();

        showMessage(
            loginMessage,
            "You have logged out successfully.",
            "success"
        );

    }
);


// =====================================
// RESTORE OWNER SESSION
// =====================================

async function initializeOwnerDashboard() {

    const token =
        localStorage.getItem(OWNER_TOKEN_KEY);

    if (!token) {

        showLogin();

        return;

    }

    showDashboard();

    await loadRequests();

}

initializeOwnerDashboard();

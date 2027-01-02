
"use strict";

// =====================================
// TRIGUARD IoT - OWNER DASHBOARD
// =====================================

const API_URL =
    "https://triguard-iot.prinxedenmark74.workers.dev";

const OWNER_TOKEN_KEY = "triguard_owner_token";
const USER_SESSION_KEY = "fireguard_session";

// =====================================
// HTML ELEMENTS
// =====================================

const loginSection = document.getElementById("ownerLogin");
const dashboardSection = document.getElementById("ownerDashboard");
const loginForm = document.getElementById("ownerLoginForm");

const loginMessage = document.getElementById("ownerLoginMessage");
const dashboardMessage = document.getElementById("dashboardMessage");

const requestsList = document.getElementById("requestsList");
const requestCount = document.getElementById("requestCount");

const approvedUsersList =
    document.getElementById("approvedUsersList");

const approvedCount =
    document.getElementById("approvedCount");

const loginButton = document.getElementById("ownerLoginButton");
const refreshButton = document.getElementById("refreshButton");
const logoutButton = document.getElementById("logoutButton");

const mainDashboardButton =
    document.getElementById("mainDashboardButton");


// =====================================
// INITIALIZATION CHECK
// =====================================

function checkElements() {

    const requiredElements = {
        loginSection,
        dashboardSection,
        loginForm,
        loginMessage,
        dashboardMessage,
        requestsList,
        requestCount,
        approvedUsersList,
        approvedCount,
        loginButton,
        refreshButton,
        logoutButton,
        mainDashboardButton
    };

    const missing = Object.entries(requiredElements)
        .filter(([name, element]) => !element)
        .map(([name]) => name);

    if (missing.length > 0) {

        console.error(
            "Owner Dashboard HTML elements missing:",
            missing
        );

        return false;
    }

    return true;
}


// =====================================
// MESSAGES
// =====================================

function showMessage(element, message, type) {

    if (!element) return;

    element.textContent = message;
    element.className = "message " + type;
}


// =====================================
// LOGIN / DASHBOARD VISIBILITY
// =====================================

function showLogin() {

    loginSection.hidden = false;
    dashboardSection.hidden = true;
}

function showDashboard() {

    loginSection.hidden = true;
    dashboardSection.hidden = false;
}


// =====================================
// LOGOUT AND SESSION EXPIRATION
// =====================================

function logout(message = "Your owner session has ended.") {

    localStorage.removeItem(OWNER_TOKEN_KEY);

    sessionStorage.removeItem(USER_SESSION_KEY);

    showLogin();

    showMessage(
        loginMessage,
        message,
        "info"
    );
}


// =====================================
// API REQUEST
// =====================================

async function apiRequest(path, options = {}) {

    const token = localStorage.getItem(OWNER_TOKEN_KEY);

    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    if (token) {

        headers.Authorization = "Bearer " + token;

    }

    let response;

    try {

        response = await fetch(
            API_URL + path,
            {
                ...options,
                headers,
                cache: "no-store"
            }
        );

    } catch (error) {

        throw new Error(
            "Unable to connect to TriGuard server. Check your internet connection."
        );

    }

    let data;

    try {

        data = await response.json();

    } catch {

        throw new Error(
            "The server returned an invalid response."
        );

    }

    if (!response.ok) {

        if (
            response.status === 401 ||
            response.status === 403
        ) {

            logout(
                "Your owner session has expired. Please sign in again."
            );

        }

        throw new Error(
            data.error || "The request failed."
        );

    }

    return data;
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
                        ownerId,
                        password
                    })
                }
            );

            if (!data.success || !data.token) {

                throw new Error(
                    "Owner authentication failed."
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

            await refreshDashboard();

        } catch (error) {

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
// REFRESH COMPLETE DASHBOARD
// =====================================

async function refreshDashboard() {

    if (!localStorage.getItem(OWNER_TOKEN_KEY)) {

        logout("Please sign in to continue.");

        return;

    }

    refreshButton.disabled = true;

    try {

        // Load both sections independently.
        const results = await Promise.allSettled([
            loadRequests(),
            loadApprovedUsers()
        ]);

        const failed = results.some(
            result => result.status === "rejected"
        );

        if (failed) {

            const errors = results
                .filter(result => result.status === "rejected")
                .map(result => result.reason.message);

            showMessage(
                dashboardMessage,
                errors.join(" | "),
                "error"
            );

        } else {

            showMessage(
                dashboardMessage,
                "Owner dashboard updated successfully.",
                "success"
            );

        }

    } finally {

        refreshButton.disabled = false;

    }

}


// =====================================
// LOAD PENDING REQUESTS
// =====================================

async function loadRequests() {

    requestsList.textContent = "Loading requests...";

    const data = await apiRequest(
        "/api/owner/requests",
        {
            method: "GET"
        }
    );

    if (!data.success) {

        throw new Error(
            data.error || "Could not load access requests."
        );

    }

    const requests = Array.isArray(data.requests)
        ? data.requests
        : [];

    requestCount.textContent = requests.length;

    requestsList.replaceChildren();

    if (requests.length === 0) {

        const empty = document.createElement("div");

        empty.className = "empty";

        empty.textContent =
            "No pending access requests.";

        requestsList.appendChild(empty);

        return;

    }

    requests.forEach(request => {

        const card = document.createElement("div");

        card.className = "request-card";

        // REQUESTER NAME

        const name = document.createElement("h3");

        name.textContent =
            request.full_name || "Unnamed requester";

        name.style.color = "#22d3ee";

        card.appendChild(name);

        // DETAILS

        function addDetail(label, value) {

            const paragraph = document.createElement("p");

            const strong = document.createElement("strong");

            strong.textContent = label + ": ";

            paragraph.appendChild(strong);

            paragraph.appendChild(
                document.createTextNode(
                    value || "--"
                )
            );

            card.appendChild(paragraph);

        }

        addDetail(
            "Request ID",
            request.id
        );

        addDetail(
            "Status",
            request.status
        );

        addDetail(
            "Requested",
            request.requested_at
                ? new Date(
                    request.requested_at
                ).toLocaleString()
                : "--"
        );

        addDetail(
            "Expires",
            request.expires_at
                ? new Date(
                    request.expires_at
                ).toLocaleString()
                : "--"
        );

        addDetail(
            "Browser",
            request.user_agent
        );

        // ACTION BUTTONS

        const actions = document.createElement("div");

        actions.className = "request-actions";

        const approveButton =
            document.createElement("button");

        approveButton.type = "button";
        approveButton.className = "primary";
        approveButton.textContent = "Approve";

        const denyButton =
            document.createElement("button");

        denyButton.type = "button";
        denyButton.className = "danger";
        denyButton.textContent = "Deny";

        approveButton.addEventListener(
            "click",
            () => reviewRequest(
                request.id,
                "approve",
                approveButton,
                denyButton
            )
        );

        denyButton.addEventListener(
            "click",
            () => reviewRequest(
                request.id,
                "deny",
                approveButton,
                denyButton
            )
        );

        actions.append(
            approveButton,
            denyButton
        );

        card.appendChild(actions);

        requestsList.appendChild(card);

    });

}


// =====================================
// LOAD APPROVED USERS
// =====================================

async function loadApprovedUsers() {

    approvedUsersList.textContent =
        "Loading approved users...";

    const data = await apiRequest(
        "/api/owner/users",
        {
            method: "GET"
        }
    );

    if (!data.success) {

        throw new Error(
            data.error || "Could not load approved users."
        );

    }

    const users = Array.isArray(data.users)
        ? data.users
        : [];

    approvedCount.textContent = users.length;

    approvedUsersList.replaceChildren();

    if (users.length === 0) {

        const empty = document.createElement("div");

        empty.className = "empty";

        empty.textContent =
            "No approved users found.";

        approvedUsersList.appendChild(empty);

        return;

    }

    users.forEach(user => {

        const card = document.createElement("div");

        card.className = "request-card";

        // USER NAME

        const name = document.createElement("h3");

        name.textContent =
            user.full_name || "Unnamed user";

        name.style.color = "#22d3ee";

        card.appendChild(name);

        // USER DETAILS

        function addDetail(label, value) {

            const paragraph = document.createElement("p");

            const strong = document.createElement("strong");

            strong.textContent = label + ": ";

            paragraph.appendChild(strong);

            paragraph.appendChild(
                document.createTextNode(
                    value || "--"
                )
            );

            card.appendChild(paragraph);

        }

        addDetail(
            "Request ID",
            user.id
        );

        addDetail(
            "Approved On",
            user.reviewed_at
                ? new Date(
                    user.reviewed_at
                ).toLocaleString()
                : "--"
        );

        const expiryTime = user.expires_at
            ? new Date(user.expires_at)
            : null;

        const isExpired =
            !expiryTime ||
            expiryTime.getTime() <= Date.now();

        addDetail(
            "Access Status",
            isExpired ? "Expired" : "Active"
        );

        addDetail(
            "Access Expires",
            expiryTime
                ? expiryTime.toLocaleString()
                : "--"
        );

        // REMOVE BUTTON

        const actions = document.createElement("div");

        actions.className = "request-actions";

        const removeButton =
            document.createElement("button");

        removeButton.type = "button";
        removeButton.className = "danger";
        removeButton.textContent = "Remove User";

        removeButton.addEventListener(
            "click",
            () => removeApprovedUser(
                user.id,
                user.full_name,
                removeButton
            )
        );

        actions.appendChild(removeButton);

        card.appendChild(actions);

        approvedUsersList.appendChild(card);

    });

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
        action === "approve"
            ? "approve"
            : "deny";

    const confirmed = confirm(
        "Are you sure you want to " +
        actionText +
        " this access request?"
    );

    if (!confirmed) return;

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
                ("Access request " + actionText + "d."),
            "success"
        );

        await refreshDashboard();

    } catch (error) {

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
// REMOVE APPROVED USER
// =====================================

async function removeApprovedUser(
    requestId,
    fullName,
    removeButton
) {

    const confirmed = confirm(
        "Are you sure you want to remove " +
        (fullName || "this user") +
        " from TriGuard IoT?\n\n" +
        "This will revoke their access."
    );

    if (!confirmed) return;

    removeButton.disabled = true;
    removeButton.textContent = "Removing...";

    try {

        const data = await apiRequest(
            "/api/owner/users/remove",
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
                "User removed successfully.",
            "success"
        );

        await refreshDashboard();

    } catch (error) {

        showMessage(
            dashboardMessage,
            error.message,
            "error"
        );

        removeButton.disabled = false;
        removeButton.textContent = "Remove User";

    }

}


// =====================================
// REFRESH BUTTON
// =====================================

refreshButton.addEventListener(
    "click",
    refreshDashboard
);


// =====================================
// MAIN MONITORING DASHBOARD
// =====================================

mainDashboardButton.addEventListener(
    "click",
    function() {

        const ownerToken =
            localStorage.getItem(OWNER_TOKEN_KEY);

        if (!ownerToken) {

            logout("Please sign in as the owner first.");

            return;

        }

        sessionStorage.setItem(
            USER_SESSION_KEY,
            JSON.stringify({
                access_token: ownerToken,
                expires_in: 28800
            })
        );

        window.location.href = "dashboard.html";

    }
);


// =====================================
// LOGOUT BUTTON
// =====================================

logoutButton.addEventListener(
    "click",
    function() {

        logout(
            "You have logged out successfully."
        );

    }
);


// =====================================
// INITIALIZE OWNER DASHBOARD
// =====================================

async function initializeOwnerDashboard() {

    if (!checkElements()) return;

    const token =
        localStorage.getItem(OWNER_TOKEN_KEY);

    if (!token) {

        showLogin();

        return;

    }

    showDashboard();

    await refreshDashboard();

}

initializeOwnerDashboard();

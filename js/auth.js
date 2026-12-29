
const FireGuard = {

    // REPLACE THIS WITH YOUR REAL CLOUDFLARE WORKER URL
    API_URL: "https://YOUR-WORKER-URL.workers.dev",

    SESSION_KEY: "fireguard_session",
    DEVICE_KEY: "fireguard_device_id",

    getSession() {
        const data =
            sessionStorage.getItem(this.SESSION_KEY) ||
            localStorage.getItem(this.SESSION_KEY);

        try {
            return data ? JSON.parse(data) : null;
        } catch {
            return null;
        }
    },

    saveSession(session, remember = false) {
        localStorage.removeItem(this.SESSION_KEY);
        sessionStorage.removeItem(this.SESSION_KEY);

        const storage = remember ? localStorage : sessionStorage;

        storage.setItem(
            this.SESSION_KEY,
            JSON.stringify(session)
        );
    },

    getDeviceId() {
        return localStorage.getItem(this.DEVICE_KEY)
            || "fireguard-01";
    },

    setDeviceId(id) {
        localStorage.setItem(this.DEVICE_KEY, id);
    },

    async requestAccess(projectId, password) {
        const response = await fetch(
            this.API_URL + "/api/auth/request",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    projectId: projectId,
                    password: password
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error || "Could not submit access request."
            );
        }

        return data;
    },

    async checkAccessStatus(requestId) {
        const url = new URL(
            this.API_URL + "/api/auth/status"
        );

        url.searchParams.set("request_id", requestId);

        const response = await fetch(url);

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error || "Could not check access status."
            );
        }

        return data;
    },

    async waitForApproval(requestId, remember, messageElement) {
        const maximumWait = 30 * 60 * 1000;
        const startedAt = Date.now();

        while (Date.now() - startedAt < maximumWait) {

            await new Promise(resolve =>
                setTimeout(resolve, 3000)
            );

            const result =
                await this.checkAccessStatus(requestId);

            if (result.status === "approved") {

                if (!result.token) {
                    throw new Error(
                        "Approval received, but no access token was returned."
                    );
                }

                const session = {
                    access_token: result.token,
                    expires_in: result.expires_in
                };

                this.saveSession(session, remember);

                return session;
            }

            if (result.status === "denied") {
                throw new Error(
                    "Your access request was denied by the owner."
                );
            }

            if (result.status === "expired") {
                throw new Error(
                    "Your access request expired. Please try again."
                );
            }

            if (result.status === "pending") {
                this.showMessage(
                    messageElement,
                    "Your request is pending. Waiting for owner approval...",
                    "info"
                );
            }
        }

        throw new Error(
            "Waiting period ended. Please submit a new access request."
        );
    },

    async api(path, options = {}) {
        const session = this.getSession();

        if (!session?.access_token) {
            this.logout();
            throw new Error("Please request access again.");
        }

        const headers = {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + session.access_token,
            "X-Device-ID": this.getDeviceId(),
            ...(options.headers || {})
        };

        const response = await fetch(
            this.API_URL + path,
            {
                ...options,
                headers: headers
            }
        );

        const data = await response.json();

        if (response.status === 401) {
            this.logout();
            throw new Error("Your session expired. Please request access again.");
        }

        if (!response.ok) {
            throw new Error(
                data.error || "API request failed."
            );
        }

        return data;
    },

    logout() {
        localStorage.removeItem(this.SESSION_KEY);
        sessionStorage.removeItem(this.SESSION_KEY);

        window.location.replace("index.html");
    },

    formatDate(value) {
        return value
            ? new Date(value).toLocaleString()
            : "--";
    },

    escape(value) {
        const element = document.createElement("div");
        element.textContent = String(value ?? "");
        return element.innerHTML;
    },

    showMessage(element, message, type) {
        element.textContent = message;
        element.className = "message " + type;
    }
};


/* PROTECT DASHBOARD PAGES */

const isLoginPage =
    window.location.pathname.endsWith("index.html") ||
    window.location.pathname.endsWith("/");

if (!isLoginPage && !FireGuard.getSession()) {
    window.location.replace("index.html");
}


/* LOGIN PAGE EVENTS */

const loginForm = document.getElementById("loginForm");

if (loginForm) {

    const projectId =
        document.getElementById("projectId");

    const password =
        document.getElementById("password");

    const remember =
        document.getElementById("remember");

    const loginMessage =
        document.getElementById("loginMessage");

    const loginButton =
        document.getElementById("loginButton");

    const togglePassword =
        document.getElementById("togglePassword");

    togglePassword.addEventListener("click", function () {

        const visible = password.type === "text";

        password.type = visible ? "password" : "text";

        this.textContent = visible
            ? "Show password"
            : "Hide password";
    });

    loginForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        loginButton.disabled = true;
        loginButton.textContent = "Submitting...";

        try {

            FireGuard.showMessage(
                loginMessage,
                "Checking your Project ID and Password...",
                "info"
            );

            const request = await FireGuard.requestAccess(
                projectId.value.trim(),
                password.value
            );

            if (!request.request_id) {
                throw new Error(
                    "The server did not return an access request ID."
                );
            }

            FireGuard.showMessage(
                loginMessage,
                "Access request submitted. Waiting for owner approval...",
                "info"
            );

            loginButton.textContent = "Waiting for approval...";

            await FireGuard.waitForApproval(
                request.request_id,
                remember.checked,
                loginMessage
            );

            FireGuard.showMessage(
                loginMessage,
                "Access approved! Opening your dashboard...",
                "success"
            );

            window.location.href = "dashboard.html";

        } catch (error) {

            FireGuard.showMessage(
                loginMessage,
                error.message,
                "error"
            );

        } finally {

            loginButton.disabled = false;
            loginButton.textContent = "Request Access";

        }
    });
}


/* CLOCK */

function updateClock() {

    const clock =
        document.getElementById("currentTime");

    if (clock) {
        clock.textContent =
            new Date().toLocaleTimeString();
    }
}

updateClock();
setInterval(updateClock, 1000);

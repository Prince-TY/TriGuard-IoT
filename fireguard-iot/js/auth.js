
const FireGuard = {

    API_URL: "https://triguard-iot.prinxedenmark74.workers.dev",

    SESSION_KEY: "fireguard_session",
    DEVICE_KEY: "fireguard_device_id",
    REQUEST_KEY: "triguard_access_request",

    // =========================================
    // SESSION MANAGEMENT
    // =========================================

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

        const storage = remember
            ? localStorage
            : sessionStorage;

        storage.setItem(
            this.SESSION_KEY,
            JSON.stringify(session)
        );
    },

    getDeviceId() {

        return localStorage.getItem(this.DEVICE_KEY)
            || "TRIGUARD-ESP32-01";
    },

    setDeviceId(id) {

        localStorage.setItem(this.DEVICE_KEY, id);
    },

    // =========================================
    // API RESPONSE HANDLING
    // =========================================

    async readResponse(response) {

        let data;

        try {
            data = await response.json();
        } catch {
            throw new Error(
                "The server returned an invalid response."
            );
        }

        if (!response.ok) {

            throw new Error(
                data.error || "API request failed."
            );
        }

        return data;
    },

    // =========================================
    // REQUEST ACCESS
    // =========================================

    async requestAccess(fullName, projectId, password) {

        const enteredName =
            typeof fullName === "string"
                ? fullName.trim()
                : "";

        const enteredProjectId =
            typeof projectId === "string"
                ? projectId.trim()
                : "";

        if (
            enteredName.length < 2 ||
            enteredName.length > 100
        ) {
            throw new Error(
                "Please enter your full name (2–100 characters)."
            );
        }

        if (!enteredProjectId) {

            throw new Error(
                "Please enter your Project ID."
            );
        }

        if (
            typeof password !== "string" ||
            !password
        ) {
            throw new Error(
                "Please enter your project password."
            );
        }

        const response = await fetch(
            this.API_URL + "/api/auth/request",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    fullName: enteredName,
                    projectId: enteredProjectId,
                    password: password
                })
            }
        );

        const data = await this.readResponse(response);

        // Remove any previous temporary request.
        sessionStorage.removeItem(this.REQUEST_KEY);

        // Verify the Worker returned a request ID and secret.
        if (
            !data.request_id ||
            typeof data.poll_secret !== "string" ||
            !data.poll_secret
        ) {
            throw new Error(
                "The server did not return a secure access request."
            );
        }

        // Store the secret only in the current browser tab.
        sessionStorage.setItem(
            this.REQUEST_KEY,
            JSON.stringify({
                request_id: data.request_id,
                poll_secret: data.poll_secret
            })
        );

        return data;
    },

    // =========================================
    // CHECK ACCESS REQUEST STATUS
    // =========================================

    async checkAccessStatus(requestId) {

        const savedRequest =
            sessionStorage.getItem(this.REQUEST_KEY);

        let requestData;

        try {

            requestData = savedRequest
                ? JSON.parse(savedRequest)
                : null;

        } catch {

            requestData = null;
        }

        // Check that this browser owns the request.
        if (
            requestData?.request_id !== requestId ||
            !requestData?.poll_secret
        ) {
            throw new Error(
                "Access request verification failed. Please submit again."
            );
        }

        const url = new URL(
            this.API_URL + "/api/auth/status"
        );

        url.searchParams.set(
            "request_id",
            requestId
        );

        const response = await fetch(
            url.toString(),
            {
                method: "GET",
                cache: "no-store",

                headers: {
                    "X-Request-Secret":
                        requestData.poll_secret
                }
            }
        );

        return await this.readResponse(response);
    },

    // =========================================
    // WAIT FOR OWNER APPROVAL
    // =========================================

    async waitForApproval(
        requestId,
        remember,
        messageElement
    ) {

        const maximumWait = 30 * 60 * 1000;
        const startedAt = Date.now();

        while (
            Date.now() - startedAt < maximumWait
        ) {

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

                // The temporary secret is no longer needed.
                sessionStorage.removeItem(
                    this.REQUEST_KEY
                );

                return session;
            }

            if (result.status === "denied") {

                sessionStorage.removeItem(
                    this.REQUEST_KEY
                );

                throw new Error(
                    "Your access request was denied by the owner."
                );
            }

            if (result.status === "expired") {

                sessionStorage.removeItem(
                    this.REQUEST_KEY
                );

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

        // Clear the secret after the waiting period.
        sessionStorage.removeItem(
            this.REQUEST_KEY
        );

        throw new Error(
            "Waiting period ended. Please submit a new access request."
        );
    },

    // =========================================
    // AUTHENTICATED API REQUESTS
    // =========================================

    async api(path, options = {}) {

        const session = this.getSession();

        if (!session?.access_token) {

            this.logout();

            throw new Error(
                "Please request access again."
            );
        }

        const url = new URL(
            path,
            this.API_URL.replace(/\/$/, "") + "/"
        );

        // Add device ID to device-specific routes.
        const deviceRoutes = [
            "/api/dashboard",
            "/api/history",
            "/api/alerts"
        ];

        if (
            deviceRoutes.includes(url.pathname) &&
            !url.searchParams.has("device_id")
        ) {

            url.searchParams.set(
                "device_id",
                this.getDeviceId()
            );
        }

        const headers = {
            "Content-Type": "application/json",

            "Authorization":
                "Bearer " + session.access_token,

            "X-Device-ID":
                this.getDeviceId(),

            ...(options.headers || {})
        };

        const response = await fetch(
            url.toString(),
            {
                ...options,
                headers: headers
            }
        );

        if (response.status === 401) {

            this.logout();

            throw new Error(
                "Your session expired. Please request access again."
            );
        }

        return await this.readResponse(response);
    },

    // =========================================
    // LOGOUT
    // =========================================

    logout() {

        localStorage.removeItem(this.SESSION_KEY);

        sessionStorage.removeItem(this.SESSION_KEY);

        sessionStorage.removeItem(this.REQUEST_KEY);

        window.location.replace("index.html");
    },

    // =========================================
    // DATE FORMATTING
    // =========================================

    formatDate(value) {

        return value
            ? new Date(value).toLocaleString()
            : "--";
    },

    // =========================================
    // HTML ESCAPING
    // =========================================

    escape(value) {

        const element = document.createElement("div");

        element.textContent = String(value ?? "");

        return element.innerHTML;
    },

    // =========================================
    // DISPLAY MESSAGES
    // =========================================

    showMessage(element, message, type) {

        if (!element) return;

        element.textContent = message;

        element.className = "message " + type;
    }
};


// =============================================
// PROTECT DASHBOARD PAGES
// =============================================

const isLoginPage =
    window.location.pathname.endsWith("index.html") ||
    window.location.pathname.endsWith("/");

if (
    !isLoginPage &&
    !FireGuard.getSession()
) {
    window.location.replace("index.html");
}


// =============================================
// LOGIN PAGE EVENTS
// =============================================

const loginForm =
    document.getElementById("loginForm");

if (loginForm) {

    // Read all three existing HTML inputs.
    const fullName =
        document.getElementById("fullName");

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


    // =========================================
    // PASSWORD VISIBILITY
    // =========================================

    if (togglePassword && password) {

        togglePassword.addEventListener(
            "click",
            function () {

                const visible =
                    password.type === "text";

                password.type = visible
                    ? "password"
                    : "text";

                this.textContent = visible
                    ? "Show password"
                    : "Hide password";
            }
        );
    }


    // =========================================
    // SUBMIT ACCESS REQUEST
    // =========================================

    loginForm.addEventListener(
        "submit",
        async function (event) {

            event.preventDefault();

            // Read values from the form.
            const enteredName =
                fullName?.value.trim() || "";

            const enteredProjectId =
                projectId?.value.trim() || "";

            const enteredPassword =
                password?.value || "";


            // Validate Full Name.
            if (
                enteredName.length < 2 ||
                enteredName.length > 100
            ) {

                FireGuard.showMessage(
                    loginMessage,
                    "Please enter your full name (2–100 characters).",
                    "error"
                );

                fullName?.focus();

                return;
            }


            // Validate Project ID.
            if (!enteredProjectId) {

                FireGuard.showMessage(
                    loginMessage,
                    "Please enter your Project ID.",
                    "error"
                );

                projectId?.focus();

                return;
            }


            // Validate Password.
            if (!enteredPassword) {

                FireGuard.showMessage(
                    loginMessage,
                    "Please enter your project password.",
                    "error"
                );

                password?.focus();

                return;
            }


            if (loginButton) {

                loginButton.disabled = true;

                loginButton.textContent = "Submitting...";
            }


            try {

                FireGuard.showMessage(
                    loginMessage,
                    "Submitting your access request...",
                    "info"
                );


                // Send all three validated values.
                const request =
                    await FireGuard.requestAccess(
                        enteredName,
                        enteredProjectId,
                        enteredPassword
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


                if (loginButton) {

                    loginButton.textContent =
                        "Waiting for approval...";
                }


                // Wait for owner approval.
                await FireGuard.waitForApproval(
                    request.request_id,
                    remember?.checked || false,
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
                    error.message || "An unexpected error occurred.",
                    "error"
                );


            } finally {

                if (loginButton) {

                    loginButton.disabled = false;

                    loginButton.textContent = "Request Access";
                }
            }
        }
    );
}


// =============================================
// LIVE CLOCK
// =============================================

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

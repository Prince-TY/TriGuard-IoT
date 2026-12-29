const FireGuard = {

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

        const storage = remember
            ? localStorage
            : sessionStorage;

        storage.setItem(
            this.SESSION_KEY,
            JSON.stringify(session)
        );
    },

    updateSession(session) {

        const storage =
            localStorage.getItem(this.SESSION_KEY)
                ? localStorage
                : sessionStorage;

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

    async login(email, password, remember) {

        const response = await fetch(
            this.API_URL + "/api/login",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    email: email,
                    password: password
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error || "Login failed."
            );
        }

        this.saveSession(data, remember);

        return data;
    },

    async refreshSession() {

        const session = this.getSession();

        if (!session?.refresh_token) {
            throw new Error("Session expired.");
        }

        const response = await fetch(
            this.API_URL + "/api/refresh",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    refresh_token: session.refresh_token
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            this.logout();
            throw new Error("Please log in again.");
        }

        this.updateSession(data);

        return data;
    },

    async api(path, options = {}, retry = true) {

        const session = this.getSession();

        if (!session?.access_token) {
            this.logout();
            throw new Error("Please log in.");
        }

        const headers = {
            "Content-Type": "application/json",
            "Authorization":
                "Bearer " + session.access_token,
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

        if (response.status === 401 && retry) {
            await this.refreshSession();

            return this.api(path, options, false);
        }

        const data = await response.json();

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

const loginForm =
    document.getElementById("loginForm");

if (loginForm) {

    const email =
        document.getElementById("email");

    const password =
        document.getElementById("password");

    const remember =
        document.getElementById("remember");

    const loginMessage =
        document.getElementById("loginMessage");

    const loginButton =
        document.getElementById("loginButton");

    document.getElementById("togglePassword")
        .addEventListener("click", function () {

            const visible =
                password.type === "text";

            password.type =
                visible ? "password" : "text";

            this.textContent =
                visible
                    ? "Show password"
                    : "Hide password";
        });

    loginForm.addEventListener(
        "submit",
        async function (event) {

            event.preventDefault();

            loginButton.disabled = true;
            loginButton.textContent =
                "Connecting...";

            FireGuard.showMessage(
                loginMessage,
                "Authenticating...",
                "info"
            );

            try {

                await FireGuard.login(
                    email.value.trim(),
                    password.value,
                    remember.checked
                );

                window.location.href =
                    "dashboard.html";

            } catch (error) {

                FireGuard.showMessage(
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
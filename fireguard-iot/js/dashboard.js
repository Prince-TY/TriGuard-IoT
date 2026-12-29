let chartReadings = [];

let dashboardLoading = false;

function setText(id, value) {

    const element = document.getElementById(id);

    if (element) {
        element.textContent = value;
    }

}

function formatNumber(value) {

    if (value === null || value === undefined) {
        return "--";
    }

    return Number(value).toFixed(1);
}

function outputText(value) {

    if (value === true) return "ON";

    if (value === false) return "OFF";

    return "--";
}

function drawChart(readings) {

    const canvas =
        document.getElementById("sensorChart");

    if (!canvas) return;

    const width = canvas.clientWidth;

    const height = canvas.clientHeight;

    if (!width || !height) return;

    const ratio = window.devicePixelRatio || 1;

    canvas.width = width * ratio;

    canvas.height = height * ratio;

    const ctx = canvas.getContext("2d");

    ctx.scale(ratio, ratio);

    const left = 42;

    const right = width - 15;

    const top = 15;

    const bottom = height - 30;

    ctx.clearRect(0, 0, width, height);

    ctx.font = "10px Arial";

    ctx.strokeStyle = "#263750";

    ctx.fillStyle = "#8b9bb4";

    for (let value = 0; value <= 100; value += 20) {

        const y =
            bottom - value / 100 * (bottom - top);

        ctx.beginPath();

        ctx.moveTo(left, y);

        ctx.lineTo(right, y);

        ctx.stroke();

        ctx.fillText(value, 5, y + 4);
    }

    if (!readings.length) {

        ctx.fillText(
            "Waiting for readings...",
            left + 15,
            top + 25
        );

        return;
    }

    function plot(key, color) {

        ctx.beginPath();

        ctx.strokeStyle = color;

        ctx.lineWidth = 2;

        let started = false;

        readings.forEach(function (reading, index) {

            if (reading[key] == null) return;

            const x = left +
                index / Math.max(readings.length - 1, 1)
                * (right - left);

            const value = Math.max(
                0,
                Math.min(100, Number(reading[key]))
            );

            const y = bottom -
                value / 100 * (bottom - top);

            if (!started) {

                ctx.moveTo(x, y);

                started = true;

            } else {

                ctx.lineTo(x, y);
            }

            ctx.fillStyle = color;

            ctx.fillRect(x - 2, y - 2, 4, 4);

        });

        ctx.stroke();
    }

    plot("temperature", "#f59e0b");

    plot("humidity", "#3b82f6");
}


function updateRecent(readings) {

    const container =
        document.getElementById("recentReadings");

    if (!readings.length) {

        container.innerHTML =
            '<p class="empty-state">No readings available.</p>';

        return;
    }

    container.innerHTML = readings
        .slice(-5)
        .reverse()
        .map(function (item) {

            return `
                <div class="hardware-row">
                    <span>
                        ${FireGuard.escape(
                            FireGuard.formatDate(item.created_at)
                        )}
                    </span>

                    <strong>
                        ${formatNumber(item.temperature)} °C
                        /
                        ${formatNumber(item.humidity)} %
                    </strong>
                </div>
            `;
        })
        .join("");
}


function updateDashboard(data) {

    const latest = data.latest;

    const readings = data.readings || [];

    chartReadings = readings;

    drawChart(readings);

    updateRecent(readings);

    if (!latest) {

        setText("systemStatus", "No device readings");

        setText("deviceStatus", "Waiting for ESP32");

        return;
    }

    const age = Date.now() -
        new Date(latest.created_at).getTime();

    const online = age >= 0 && age < 30000;

    const abnormal =
        latest.flame === true ||
        latest.gas_alarm === true ||
        latest.temperature_alarm === true ||
        latest.sensor_fault === true;

    const banner =
        document.getElementById("systemBanner");

    banner.className = "status-banner " +
        (abnormal ? "danger" : online ? "safe" : "offline");

    setText(
        "systemStatus",
        abnormal
            ? "WARNING — ABNORMAL CONDITION"
            : online
                ? "SYSTEM NORMAL"
                : "DEVICE OFFLINE"
    );

    setText(
        "systemIcon",
        abnormal ? "⚠" : online ? "●" : "○"
    );

    setText(
        "deviceStatus",
        "Last update: " +
        FireGuard.formatDate(latest.created_at)
    );

    setText(
        "temperature",
        formatNumber(latest.temperature)
    );

    setText(
        "humidity",
        formatNumber(latest.humidity)
    );

    setText(
        "gasLevel",
        latest.gas_raw ?? "--"
    );

    setText(
        "gasStatus",
        latest.gas_alarm
            ? "WARNING"
            : "No gas alarm reported"
    );

    setText(
        "flameStatus",
        latest.flame ? "DETECTED" : "CLEAR"
    );

    document.getElementById(
        "flameStatus"
    ).style.color = latest.flame
        ? "var(--red)"
        : "var(--green)";

    setText("fanStatus", outputText(latest.fan));

    setText("pumpStatus", outputText(latest.pump));

    setText("buzzerStatus", outputText(latest.buzzer));

    setText("redStatus", outputText(latest.red_led));

    setText("greenStatus", outputText(latest.green_led));

    setText("fanModeStatus", latest.fan_mode || "--");
}


async function loadDashboard() {

    if (dashboardLoading) return;

    dashboardLoading = true;

    try {

        const data =
            await FireGuard.api("/api/dashboard");

        updateDashboard(data);

    } catch (error) {

        document.getElementById(
            "systemBanner"
        ).className = "status-banner offline";

        setText("systemStatus", "Connection unavailable");

        setText("deviceStatus", error.message);

    } finally {

        dashboardLoading = false;

    }

}

window.addEventListener("resize", function () {

    drawChart(chartReadings);

});

loadDashboard();

setInterval(loadDashboard, 5000);
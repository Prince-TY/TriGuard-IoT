let alertRecords = [];

function countAlerts(type) {

    return alertRecords.filter(
        alert => alert.type === type
    ).length;
}


function updateAlertSummary() {

    document.getElementById(
        "totalAlerts"
    ).textContent = alertRecords.length;

    document.getElementById(
        "fireAlerts"
    ).textContent = countAlerts("fire");

    document.getElementById(
        "gasAlerts"
    ).textContent = countAlerts("gas");

    document.getElementById(
        "temperatureAlerts"
    ).textContent = countAlerts("temperature");
}


function renderAlerts(filter = "all") {

    const container =
        document.getElementById("alertList");

    const filtered = filter === "all"
        ? alertRecords
        : alertRecords.filter(
            alert => alert.type === filter
        );

    if (!filtered.length) {

        container.innerHTML = `
            <p class="empty-state">
                No matching alerts.
            </p>
        `;

        return;
    }

    container.innerHTML = filtered.map(function (alert) {

        return `
            <article class="alert-item">

                <h3>
                    ⚠ ${FireGuard.escape(
                        alert.type.toUpperCase()
                    )}
                </h3>

                <p>
                    ${FireGuard.escape(alert.message)}
                </p>

                <small>
                    ${FireGuard.escape(
                        FireGuard.formatDate(alert.created_at)
                    )}
                </small>

            </article>
        `;

    }).join("");
}


async function loadAlerts() {

    try {

        const data =
            await FireGuard.api("/api/alerts");

        alertRecords = data.alerts || [];

        updateAlertSummary();

        renderAlerts(
            document.getElementById("alertFilter").value
        );

    } catch (error) {

        FireGuard.showMessage(
            document.getElementById("alertsMessage"),
            error.message,
            "error"
        );

    }

}


document.getElementById("alertFilter")
    .addEventListener("change", function () {

        renderAlerts(this.value);

    });


loadAlerts();

setInterval(loadAlerts, 10000);
let historyRecords = [];

function historyValue(value) {

    return value == null ? "--" : value;
}

function historyState(value) {

    return value ? "ON" : "OFF";
}

function renderHistory(records) {

    const table =
        document.getElementById("historyTable");

    if (!records.length) {

        table.innerHTML = `
            <tr>
                <td colspan="7" class="empty-state">
                    No matching records.
                </td>
            </tr>
        `;

        return;
    }

    table.innerHTML = records.map(function (item) {

        return `
            <tr>
                <td>
                    ${FireGuard.escape(
                        FireGuard.formatDate(item.created_at)
                    )}
                </td>

                <td>${historyValue(item.temperature)} °C</td>

                <td>${historyValue(item.humidity)} %</td>

                <td>${historyValue(item.gas_raw)}</td>

                <td>${item.flame ? "DETECTED" : "CLEAR"}</td>

                <td>${historyState(item.fan)}</td>

                <td>${historyState(item.pump)}</td>
            </tr>
        `;

    }).join("");
}


function updateHistorySummary(records) {

    document.getElementById(
        "totalRecords"
    ).textContent = records.length;

    if (!records.length) {

        document.getElementById(
            "maxTemperature"
        ).textContent = "--";

        document.getElementById(
            "avgHumidity"
        ).textContent = "--";

        document.getElementById(
            "maxGas"
        ).textContent = "--";

        return;
    }

    const temperatures = records
        .filter(r => r.temperature != null)
        .map(r => Number(r.temperature));

    const humidities = records
        .filter(r => r.humidity != null)
        .map(r => Number(r.humidity));

    const gases = records
        .filter(r => r.gas_raw != null)
        .map(r => Number(r.gas_raw));

    document.getElementById(
        "maxTemperature"
    ).textContent = temperatures.length
        ? Math.max(...temperatures).toFixed(1)
        : "--";

    document.getElementById(
        "avgHumidity"
    ).textContent = humidities.length
        ? (
            humidities.reduce((a, b) => a + b, 0)
            / humidities.length
        ).toFixed(1)
        : "--";

    document.getElementById(
        "maxGas"
    ).textContent = gases.length
        ? Math.max(...gases)
        : "--";
}


async function loadHistory(date = "") {

    try {

        const path = date
            ? "/api/history?date=" +
              encodeURIComponent(date)
            : "/api/history";

        const data = await FireGuard.api(path);

        historyRecords = data.readings || [];

        renderHistory(historyRecords);

        updateHistorySummary(historyRecords);

        document.getElementById(
            "historyMessage"
        ).className = "message";

    } catch (error) {

        FireGuard.showMessage(
            document.getElementById("historyMessage"),
            error.message,
            "error"
        );

    }

}


function exportCSV() {

    const columns = [
        "created_at",
        "temperature",
        "humidity",
        "gas_raw",
        "flame",
        "fan",
        "pump",
        "buzzer",
        "red_led",
        "green_led",
        "fan_mode"
    ];

    function csvCell(value) {

        const text = String(value ?? "")
            .replace(/"/g, '""');

        return `"${text}"`;
    }

    const csv = [
        columns.join(","),
        ...historyRecords.map(record =>
            columns.map(
                column => csvCell(record[column])
            ).join(",")
        )
    ].join("\n");

    const blob = new Blob(
        [csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download = "fireguard_history.csv";

    link.click();

    URL.revokeObjectURL(url);
}


document.getElementById("filterButton")
    .addEventListener("click", function () {

        loadHistory(
            document.getElementById("dateFilter").value
        );
    });


document.getElementById("clearFilter")
    .addEventListener("click", function () {

        document.getElementById("dateFilter").value = "";

        loadHistory();
    });


document.getElementById("exportButton")
    .addEventListener("click", exportCSV);


loadHistory();
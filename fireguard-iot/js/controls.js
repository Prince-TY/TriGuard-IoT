const controlsMessage =
    document.getElementById("controlsMessage");

let controlsLoading = false;

function controlOutput(value) {

    return value ? "ON" : "OFF";
}


async function loadControls() {

    if (controlsLoading) return;

    controlsLoading = true;

    try {

        const data =
            await FireGuard.api("/api/dashboard");

        const latest = data.latest;

        const settings = data.settings;

        if (latest) {

            document.getElementById(
                "actualFan"
            ).textContent = controlOutput(latest.fan);

            document.getElementById(
                "actualPump"
            ).textContent = controlOutput(latest.pump);

            document.getElementById(
                "actualBuzzer"
            ).textContent = controlOutput(latest.buzzer);

        }

        if (settings) {

            document.getElementById(
                "currentFanMode"
            ).textContent = settings.fan_mode;

            document.getElementById(
                "monitoringStatus"
            ).textContent = settings.monitoring
                ? "ENABLED"
                : "STANDBY";
        }

    } catch (error) {

        FireGuard.showMessage(
            controlsMessage,
            error.message,
            "error"
        );

    } finally {

        controlsLoading = false;

    }

}


async function sendCommand(command) {

    try {

        FireGuard.showMessage(
            controlsMessage,
            "Sending command...",
            "info"
        );

        await FireGuard.api(
            "/api/commands",
            {
                method: "POST",

                body: JSON.stringify(command)
            }
        );

        FireGuard.showMessage(
            controlsMessage,
            "Command saved. Waiting for ESP32 update.",
            "success"
        );

        await loadControls();

    } catch (error) {

        FireGuard.showMessage(
            controlsMessage,
            error.message,
            "error"
        );

    }

}


document.querySelectorAll("[data-mode]")
    .forEach(function (button) {

        button.addEventListener("click", function () {

            sendCommand({
                fan_mode: button.dataset.mode
            });

        });

    });


document.getElementById("enableMonitoring")
    .addEventListener("click", function () {

        sendCommand({
            monitoring: true
        });

    });


document.getElementById("disableMonitoring")
    .addEventListener("click", function () {

        sendCommand({
            monitoring: false
        });

    });


loadControls();

setInterval(loadControls, 5000);
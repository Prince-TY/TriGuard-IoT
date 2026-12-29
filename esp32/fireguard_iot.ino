#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>

#include <DHT.h>
#include <ArduinoJson.h>
#include <LiquidCrystal_I2C.h>


// =====================================
// WIFI SETTINGS
// =====================================

const char* WIFI_NAME = "YOUR_WIFI_NAME";

const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";


// =====================================
// CLOUD SETTINGS
// =====================================

const char* API_URL =
    "https://YOUR-WORKER-URL.workers.dev/api/device";

const char* DEVICE_ID = "fireguard-01";

const char* DEVICE_KEY = "YOUR_PRIVATE_DEVICE_KEY";


// =====================================
// PIN DEFINITIONS
// =====================================

#define DHT_PIN          4

#define GAS_PIN          34

#define FLAME_PIN        27

#define FAN_RELAY        23

#define PUMP_RELAY       26

#define BUZZER_PIN       25

#define RED_LED          18

#define GREEN_LED        19

#define FAN_BUTTON       32

#define MONITOR_BUTTON   33


// =====================================
// HARDWARE SETTINGS
// =====================================

#define DHT_TYPE DHT11

// Common relay boards are active LOW.
// Verify your actual relay module.

#define RELAY_ON LOW

#define RELAY_OFF HIGH

// Many flame modules output LOW on detection.
// Verify your module before using this setting.

#define FLAME_DETECTED LOW

// Prototype thresholds only.
// Must be calibrated for your own sensors.

const float FAN_TEMP = 30.0;

const float HIGH_TEMP = 40.0;

const int GAS_LIMIT = 1800;


// =====================================
// OBJECTS
// =====================================

DHT dht(DHT_PIN, DHT_TYPE);

LiquidCrystal_I2C lcd(0x27, 16, 2);


// =====================================
// SYSTEM VARIABLES
// =====================================

float temperature = NAN;

float humidity = NAN;

int gasValue = 0;

bool flameDetected = false;

bool gasAlarm = false;

bool temperatureAlarm = false;

bool sensorFault = true;

bool fanState = false;

bool pumpState = false;

bool buzzerState = false;

bool redState = false;

bool greenState = false;

bool monitoring = true;

bool localStandby = false;

String fanMode = "AUTO";


// =====================================
// TIMERS
// =====================================

unsigned long lastDHT = 0;

unsigned long lastLCD = 0;

unsigned long lastCloud = 0;

unsigned long lastWiFiAttempt = 0;

unsigned long lastFanButton = 0;

unsigned long lastMonitorButton = 0;

const unsigned long DHT_INTERVAL = 2500;

const unsigned long LCD_INTERVAL = 1000;

const unsigned long CLOUD_INTERVAL = 5000;

const unsigned long WIFI_INTERVAL = 15000;

const unsigned long DEBOUNCE_TIME = 300;


// =====================================
// WIFI CONNECTION
// =====================================

void connectWiFi() {

    if (WiFi.status() == WL_CONNECTED) {

        return;

    }

    WiFi.begin(WIFI_NAME, WIFI_PASSWORD);

    Serial.println("Connecting to Wi-Fi...");
}


// =====================================
// READ SENSORS
// =====================================

void readSensors() {

    gasValue = analogRead(GAS_PIN);

    flameDetected =
        digitalRead(FLAME_PIN) == FLAME_DETECTED;

    gasAlarm = gasValue >= GAS_LIMIT;

    if (
        millis() - lastDHT >= DHT_INTERVAL
    ) {

        lastDHT = millis();

        float newTemperature =
            dht.readTemperature();

        float newHumidity =
            dht.readHumidity();

        if (
            isnan(newTemperature) ||
            isnan(newHumidity)
        ) {

            sensorFault = true;

        } else {

            temperature = newTemperature;

            humidity = newHumidity;

            sensorFault = false;

        }

    }

    temperatureAlarm =
        !sensorFault &&
        temperature >= HIGH_TEMP;
}


// =====================================
// MANUAL BUTTONS
// =====================================

void readButtons() {

    if (
        digitalRead(FAN_BUTTON) == LOW &&
        millis() - lastFanButton > DEBOUNCE_TIME
    ) {

        lastFanButton = millis();

        if (fanMode == "MANUAL_ON") {

            fanMode = "MANUAL_OFF";

        } else {

            fanMode = "MANUAL_ON";

        }

        Serial.println("Local fan mode: " + fanMode);
    }

    if (
        digitalRead(MONITOR_BUTTON) == LOW &&
        millis() - lastMonitorButton > DEBOUNCE_TIME
    ) {

        lastMonitorButton = millis();

        localStandby = !localStandby;

        Serial.print("Local standby: ");

        Serial.println(localStandby);
    }
}


// =====================================
// HARDWARE CONTROL
// =====================================

void updateOutputs() {

    // Emergency conditions

    bool danger =
        flameDetected ||
        gasAlarm ||
        temperatureAlarm ||
        sensorFault;


    // FAN CONTROL

    if (gasAlarm) {

        // Never automatically ventilate
        // during suspected gas leakage.

        fanState = false;

    } else if (fanMode == "MANUAL_ON") {

        fanState = true;

    } else if (fanMode == "MANUAL_OFF") {

        fanState = false;

    } else {

        fanState =
            !sensorFault &&
            temperature >= FAN_TEMP;

    }


    // LOCAL FIRE RESPONSE

    pumpState = flameDetected;


    // EMERGENCY INDICATORS

    buzzerState = danger;

    redState = danger;

    greenState = !danger;


    // WRITE OUTPUTS

    digitalWrite(
        FAN_RELAY,
        fanState ? RELAY_ON : RELAY_OFF
    );

    digitalWrite(
        PUMP_RELAY,
        pumpState ? RELAY_ON : RELAY_OFF
    );

    digitalWrite(BUZZER_PIN, buzzerState);

    digitalWrite(RED_LED, redState);

    digitalWrite(GREEN_LED, greenState);
}


// =====================================
// LCD DISPLAY
// =====================================

void updateLCD() {

    lcd.clear();

    lcd.setCursor(0, 0);

    lcd.print("T:");

    if (sensorFault) {

        lcd.print("--");

    } else {

        lcd.print(temperature, 1);

    }

    lcd.print("C H:");

    if (sensorFault) {

        lcd.print("--");

    } else {

        lcd.print(humidity, 0);

        lcd.print("%");

    }

    lcd.setCursor(0, 1);

    if (flameDetected) {

        lcd.print("FIRE DETECTED!");

    } else if (gasAlarm) {

        lcd.print("GAS/SMOKE ALERT");

    } else if (sensorFault) {

        lcd.print("SENSOR ERROR");

    } else if (temperatureAlarm) {

        lcd.print("HIGH TEMP ALERT");

    } else if (localStandby) {

        lcd.print("LOCAL STANDBY");

    } else {

        lcd.print("NORMAL G:");

        lcd.print(gasValue);

    }

    if (WiFi.status() == WL_CONNECTED) {

        lcd.setCursor(15, 1);

        lcd.print("*");

    }
}


// =====================================
// SEND DATA TO CLOUD
// =====================================

void sendToCloud() {

    if (WiFi.status() != WL_CONNECTED) {

        return;

    }

    WiFiClientSecure client;

    // Replace this prototype option with
    // certificate verification before deployment.

    client.setInsecure();

    HTTPClient http;

    if (!http.begin(client, API_URL)) {

        Serial.println("HTTP initialization failed.");

        return;

    }

    http.setTimeout(1500);

    http.addHeader(
        "Content-Type",
        "application/json"
    );

    JsonDocument data;

    data["device_id"] = DEVICE_ID;

    data["device_key"] = DEVICE_KEY;

    JsonObject readings =
        data["readings"].to<JsonObject>();

    if (sensorFault) {

        readings["temperature"] = nullptr;

        readings["humidity"] = nullptr;

    } else {

        readings["temperature"] = temperature;

        readings["humidity"] = humidity;

    }

    readings["gas_raw"] = gasValue;

    readings["flame"] = flameDetected;

    readings["gas_alarm"] = gasAlarm;

    readings["temperature_alarm"] =
        temperatureAlarm;

    readings["sensor_fault"] = sensorFault;

    readings["fan"] = fanState;

    readings["pump"] = pumpState;

    readings["buzzer"] = buzzerState;

    readings["red_led"] = redState;

    readings["green_led"] = greenState;

    readings["fan_mode"] = fanMode;


    String requestBody;

    serializeJson(data, requestBody);


    int httpCode = http.POST(requestBody);

    Serial.print("HTTP response: ");

    Serial.println(httpCode);


    if (httpCode == 200) {

        String response = http.getString();

        JsonDocument result;

        DeserializationError error =
            deserializeJson(result, response);

        if (!error) {

            const char* remoteMode =
                result["fan_mode"] | "AUTO";

            fanMode = String(remoteMode);

            monitoring =
                result["monitoring"] | true;

            Serial.print("Cloud fan mode: ");

            Serial.println(fanMode);

            Serial.print("Monitoring: ");

            Serial.println(monitoring);

        }

    } else {

        Serial.println("Cloud update failed.");

    }

    http.end();
}


// =====================================
// SETUP
// =====================================

void setup() {

    Serial.begin(115200);

    // Configure relays OFF first.

    digitalWrite(FAN_RELAY, RELAY_OFF);

    digitalWrite(PUMP_RELAY, RELAY_OFF);

    pinMode(FAN_RELAY, OUTPUT);

    pinMode(PUMP_RELAY, OUTPUT);


    pinMode(GAS_PIN, INPUT);

    pinMode(FLAME_PIN, INPUT);

    pinMode(BUZZER_PIN, OUTPUT);

    pinMode(RED_LED, OUTPUT);

    pinMode(GREEN_LED, OUTPUT);

    pinMode(FAN_BUTTON, INPUT_PULLUP);

    pinMode(MONITOR_BUTTON, INPUT_PULLUP);


    digitalWrite(BUZZER_PIN, LOW);

    digitalWrite(RED_LED, HIGH);

    digitalWrite(GREEN_LED, LOW);


    dht.begin();

    Wire.begin(21, 22);

    lcd.init();

    lcd.backlight();

    lcd.clear();

    lcd.setCursor(0, 0);

    lcd.print("FireGuard IoT");

    lcd.setCursor(0, 1);

    lcd.print("Starting...");


    WiFi.mode(WIFI_STA);

    connectWiFi();

    Serial.println("FireGuard started.");
}


// =====================================
// MAIN LOOP
// =====================================

void loop() {

    // LOCAL PROTECTION FIRST

    readSensors();

    readButtons();

    updateOutputs();


    // LCD UPDATE

    if (
        millis() - lastLCD >= LCD_INTERVAL
    ) {

        lastLCD = millis();

        updateLCD();

    }


    // WIFI RECONNECTION

    if (
        WiFi.status() != WL_CONNECTED &&
        millis() - lastWiFiAttempt >= WIFI_INTERVAL
    ) {

        lastWiFiAttempt = millis();

        connectWiFi();

    }


    // CLOUD COMMUNICATION

    if (
        millis() - lastCloud >= CLOUD_INTERVAL
    ) {

        lastCloud = millis();

        sendToCloud();

    }


    delay(20);
}
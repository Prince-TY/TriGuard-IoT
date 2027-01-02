
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include <LiquidCrystal_I2C.h>



const char* WIFI_NAME = "Tel_Eric.Net";
const char* WIFI_PASSWORD = "IE-Q_Pi1";

// =====================================
// TRIGUARD CLOUD SETTINGS
// =====================================

const char* API_URL =
  "https://triguard-iot.prinxedenmark74.workers.dev/api/telemetry";

const char* DEVICE_ID = "TRIGUARD-ESP32-01";

// Enter your newly generated private device key.
const char* DEVICE_KEY = "6909a89648c542c0f3e8daf0f81377eccca14a85b422ac9f1aa4fa3e6b2b312fec18d741a212659b3446af1c96705a91881131c707c28e286657f22075dfd0a6";

// =====================================
// GPIO PIN ASSIGNMENTS
// =====================================

#define DHT_PIN       4
#define GAS_PIN       34
#define FLAME_PIN     27

#define FAN_RELAY     23
#define PUMP_RELAY    26

#define BUZZER_PIN    25

#define RED_LED       18
#define GREEN_LED     19
#define YELLOW_LED    15
#define BLUE_LED      13

// =====================================
// SENSOR CONFIGURATION
// =====================================

#define DHT_TYPE DHT11

#define RELAY_ON  LOW
#define RELAY_OFF HIGH

#define FLAME_DETECTED LOW

// =====================================
// THRESHOLDS
// =====================================

const float FAN_TEMP = 31.0;
const float HIGH_TEMP = 40.0;

const int GAS_LIMIT = 1800;

// =====================================
// LED BLINK SETTINGS
// =====================================

const unsigned long FLAME_BLINK_INTERVAL = 250;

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
bool yellowState = false;
bool blueState = false;

bool flameLedState = false;

bool monitoring = true;

// FAN MODES
String fanMode = "AUTO";

// =====================================
// TIMERS
// =====================================

unsigned long lastDHT = 0;
unsigned long lastLCD = 0;
unsigned long lastCloud = 0;
unsigned long lastWiFiAttempt = 0;
unsigned long lastFlameBlink = 0;

const unsigned long DHT_INTERVAL = 2500;
const unsigned long LCD_INTERVAL = 1000;
const unsigned long CLOUD_INTERVAL = 5000;
const unsigned long WIFI_INTERVAL = 15000;

// =====================================
// WIFI CONNECTION
// =====================================

void connectWiFi() {

  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  Serial.println("Connecting to Wi-Fi...");

  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
}

// =====================================
// SENSOR READING
// =====================================

void readSensors() {

  gasValue = analogRead(GAS_PIN);

  flameDetected =
    (digitalRead(FLAME_PIN) == FLAME_DETECTED);

  gasAlarm = (gasValue >= GAS_LIMIT);

  if (millis() - lastDHT >= DHT_INTERVAL) {

    lastDHT = millis();

    float newTemperature = dht.readTemperature();
    float newHumidity = dht.readHumidity();

    if (isnan(newTemperature) || isnan(newHumidity)) {

      sensorFault = true;

      Serial.println("DHT11 sensor error!");

    } else {

      temperature = newTemperature;
      humidity = newHumidity;

      sensorFault = false;
    }
  }

  temperatureAlarm =
    !sensorFault && temperature >= HIGH_TEMP;
}

// =====================================
// ACTIVE ALARM
// =====================================

String getActiveAlarm() {

  if (flameDetected) {
    return "FIRE";
  }

  if (gasAlarm) {
    return "GAS";
  }

  if (temperatureAlarm) {
    return "TEMPERATURE";
  }

  return "NORMAL";
}

// =====================================
// FLAME LED AND BUZZER
// =====================================

void updateFlameIndicator() {

  if (flameDetected) {

    if (
      millis() - lastFlameBlink >=
      FLAME_BLINK_INTERVAL
    ) {

      lastFlameBlink = millis();

      flameLedState = !flameLedState;

      digitalWrite(RED_LED, flameLedState);
    }

    redState = flameLedState;

    // Buzzer sounds only when flame is detected.
    tone(BUZZER_PIN, 3000);

    buzzerState = true;

  } else {

    digitalWrite(RED_LED, LOW);

    flameLedState = false;
    redState = false;

    noTone(BUZZER_PIN);

    buzzerState = false;
  }
}

// =====================================
// HARDWARE OUTPUT CONTROL
// =====================================

void updateOutputs() {

  // ===================================
  // FAN CONTROL
  // ===================================

  if (gasAlarm) {

    // Safety override
    fanState = false;

  } else if (fanMode == "MANUAL_ON") {

    fanState = true;

  } else if (fanMode == "MANUAL_OFF") {

    fanState = false;

  } else {

    // AUTOMATIC TEMPERATURE CONTROL
    fanState =
      !sensorFault && temperature > FAN_TEMP;
  }

  // ===================================
  // WATER PUMP
  // ===================================

  pumpState = flameDetected;

  // ===================================
  // FLAME INDICATORS
  // ===================================

  updateFlameIndicator();

  // ===================================
  // GAS INDICATOR
  // ===================================

  yellowState = gasAlarm;

  digitalWrite(YELLOW_LED, yellowState);

  // ===================================
  // GREEN LED: NORMAL CONDITIONS
  // ===================================

  greenState =
    !flameDetected &&
    !gasAlarm &&
    !temperatureAlarm &&
    !sensorFault;

  digitalWrite(GREEN_LED, greenState);

  // ===================================
  // BLUE LED: WIFI CONNECTION
  // ===================================

  blueState = (WiFi.status() == WL_CONNECTED);

  digitalWrite(BLUE_LED, blueState);

  // ===================================
  // RELAY CONTROL
  // ===================================

  digitalWrite(
    FAN_RELAY,
    fanState ? RELAY_ON : RELAY_OFF
  );

  digitalWrite(
    PUMP_RELAY,
    pumpState ? RELAY_ON : RELAY_OFF
  );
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

    lcd.print("GAS ALERT!");

  } else if (temperatureAlarm) {

    lcd.print("HIGH TEMP ALERT");

  } else if (sensorFault) {

    lcd.print("SENSOR ERROR");

  } else {

    lcd.print("NORMAL G:");
    lcd.print(gasValue);
  }

  if (fanState) {
    lcd.setCursor(14, 0);
    lcd.print("F");
  }

  if (WiFi.status() == WL_CONNECTED) {
    lcd.setCursor(15, 1);
    lcd.print("*");
  }
}

// =====================================
// RECEIVE FAN MODE FROM CLOUD
// =====================================

void receiveCloudSettings(JsonDocument& result) {

  const char* remoteMode = "";

  // Check the main response object.
  if (result["fan_mode"].is<const char*>()) {

    remoteMode = result["fan_mode"];

  }
  // Also support a response containing settings object.
  else if (
    result["settings"]["fan_mode"].is<const char*>()
  ) {

    remoteMode = result["settings"]["fan_mode"];
  }

  String newMode = String(remoteMode);

  if (
    newMode == "AUTO" ||
    newMode == "MANUAL_ON" ||
    newMode == "MANUAL_OFF"
  ) {

    if (newMode != fanMode) {

      fanMode = newMode;

      Serial.println("==========================");

      Serial.print("NEW FAN MODE: ");
      Serial.println(fanMode);

      Serial.println("==========================");
    }
  }

  if (result["monitoring"].is<bool>()) {

    monitoring = result["monitoring"].as<bool>();
  }
}

// =====================================
// SEND DATA TO TRIGUARD CLOUD
// =====================================

void sendToCloud() {

  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  WiFiClientSecure client;

  // Prototype only. Configure certificate validation
  // before real-world safety deployment.
  client.setInsecure();

  HTTPClient http;

  if (!http.begin(client, API_URL)) {

    Serial.println("HTTP initialization failed.");

    return;
  }

  http.setTimeout(5000);

  http.addHeader("Content-Type", "application/json");

  http.addHeader("X-Device-ID", DEVICE_ID);
  http.addHeader("X-Device-Key", DEVICE_KEY);

  JsonDocument data;

  // SENSOR READINGS
  if (sensorFault) {

    data["temperature"] = nullptr;
    data["humidity"] = nullptr;

  } else {

    data["temperature"] = temperature;
    data["humidity"] = humidity;
  }

  data["gas_raw"] = gasValue;

  data["flame"] = flameDetected;

  data["gas_alarm"] = gasAlarm;
  data["temperature_alarm"] = temperatureAlarm;
  data["sensor_fault"] = sensorFault;

  // OUTPUT STATUS
  data["fan"] = fanState;
  data["pump"] = pumpState;
  data["buzzer"] = buzzerState;

  data["red_led"] = redState;
  data["green_led"] = greenState;
  data["yellow_led"] = yellowState;
  data["blue_led"] = blueState;

  // Send the actual selected mode.
  data["fan_mode"] = fanMode;

  String requestBody;

  serializeJson(data, requestBody);

  Serial.print("Sending fan mode: ");
  Serial.println(fanMode);

  int httpCode = http.POST(requestBody);

  Serial.print("Cloud response: ");
  Serial.println(httpCode);

  if (httpCode > 0) {

    String response = http.getString();

    Serial.println("Cloud data:");

    Serial.println(response);

    if (httpCode == 200) {

      JsonDocument result;

      DeserializationError error =
        deserializeJson(result, response);

      if (!error) {

        receiveCloudSettings(result);

      } else {

        Serial.print("JSON parsing error: ");

        Serial.println(error.c_str());
      }
    }

  } else {

    Serial.print("Cloud connection error: ");

    Serial.println(http.errorToString(httpCode));
  }

  http.end();
}

// =====================================
// SETUP
// =====================================

void setup() {

  Serial.begin(115200);

  // INPUTS
  pinMode(GAS_PIN, INPUT);
  pinMode(FLAME_PIN, INPUT);

  // OUTPUTS
  pinMode(FAN_RELAY, OUTPUT);
  pinMode(PUMP_RELAY, OUTPUT);

  pinMode(BUZZER_PIN, OUTPUT);

  pinMode(RED_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);
  pinMode(YELLOW_LED, OUTPUT);
  pinMode(BLUE_LED, OUTPUT);

  // INITIAL OUTPUT STATES
  digitalWrite(FAN_RELAY, RELAY_OFF);
  digitalWrite(PUMP_RELAY, RELAY_OFF);

  digitalWrite(RED_LED, LOW);
  digitalWrite(GREEN_LED, LOW);
  digitalWrite(YELLOW_LED, LOW);
  digitalWrite(BLUE_LED, LOW);

  noTone(BUZZER_PIN);

  // ADC
  analogReadResolution(12);

  // SENSORS
  dht.begin();

  // LCD
  Wire.begin(21, 22);

  lcd.init();
  lcd.backlight();
  lcd.clear();

  lcd.setCursor(0, 0);
  lcd.print("TriGuard IoT");

  lcd.setCursor(0, 1);
  lcd.print("Starting...");

  // WIFI
  WiFi.mode(WIFI_STA);

  connectWiFi();

  Serial.println();

  Serial.println("==============================");
  Serial.println("TRIGUARD IoT STARTED");
  Serial.println("==============================");

  Serial.println("Red LED: Flame");
  Serial.println("Buzzer: Flame");
  Serial.println("Yellow LED: Gas");
  Serial.println("Blue LED: Wi-Fi");
  Serial.println("Green LED: Normal");

  Serial.println("Fan modes:");
  Serial.println("AUTO");
  Serial.println("MANUAL_ON");
  Serial.println("MANUAL_OFF");

  Serial.println("==============================");
}

// =====================================
// MAIN LOOP
// =====================================

void loop() {

  // LOCAL SENSOR READING
  readSensors();

  // LOCAL HARDWARE CONTROL
  updateOutputs();

  // LCD UPDATE
  if (millis() - lastLCD >= LCD_INTERVAL) {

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
  if (millis() - lastCloud >= CLOUD_INTERVAL) {

    lastCloud = millis();

    sendToCloud();
  }

  delay(20);
}

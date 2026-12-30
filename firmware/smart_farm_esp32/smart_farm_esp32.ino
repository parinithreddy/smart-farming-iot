// Smart Farming IoT Kit - ESP32 firmware
// Reads soil moisture (GPIO 34) and DHT22 (GPIO 4), sends them to the backend every 3 s,
// and applies the pump command from the reply (relay on GPIO 26, onboard LED on GPIO 2).
// Libraries: ESP32 board package (Espressif), "DHT sensor library" (Adafruit).
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>

const char* WIFI_NAME = "YOUR_WIFI_NAME";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";
const char* SERVER    = "http://192.168.1.5:8000/api/readings";   // laptop's IPv4 (ipconfig)

// shortcut: assumed calibration; replace with the sensor's raw value in air and in water
const int SOIL_DRY = 4000;
const int SOIL_WET = 1500;

const int SOIL_PIN = 34, DHT_PIN = 4, RELAY_PIN = 26, LED_PIN = 2;
DHT dht(DHT_PIN, DHT22);
float lastT = 25, lastH = 60;   // reused if one DHT read fails

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  pinMode(RELAY_PIN, OUTPUT);
  dht.begin();
  WiFi.begin(WIFI_NAME, WIFI_PASS);
  Serial.print("Connecting to Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.printf("\nConnected, ESP32 IP: %s\n", WiFi.localIP().toString().c_str());
}

void loop() {
  int raw = analogRead(SOIL_PIN);
  float soil = constrain((SOIL_DRY - raw) * 100.0 / (SOIL_DRY - SOIL_WET), 0, 100);
  float t = dht.readTemperature(), h = dht.readHumidity();
  if (!isnan(t)) lastT = t;
  if (!isnan(h)) lastH = h;

  char body[120];
  snprintf(body, sizeof body,
           "{\"soil_moisture\":%.1f,\"temperature\":%.1f,\"humidity\":%.1f,\"device_id\":\"esp32-01\"}",
           soil, lastT, lastH);

  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(SERVER);
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(body);
    String reply = http.getString();
    http.end();
    bool pumpOn = reply.indexOf("\"pump\":\"on\"") >= 0;
    digitalWrite(LED_PIN, pumpOn ? HIGH : LOW);
    digitalWrite(RELAY_PIN, pumpOn ? HIGH : LOW);   // relay jumper on HIGH (high-level trigger)
    Serial.printf("raw=%d soil=%.1f%% T=%.1f H=%.1f -> HTTP %d, pump %s\n",
                  raw, soil, lastT, lastH, code, pumpOn ? "ON" : "off");
  } else {
    digitalWrite(RELAY_PIN, LOW);   // no Wi-Fi = no stop command can arrive, so never leave the pump running
    digitalWrite(LED_PIN, LOW);
    WiFi.reconnect();
  }
  delay(3000);
}

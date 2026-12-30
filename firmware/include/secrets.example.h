#pragma once

// Copy this file to firmware/include/secrets.h (gitignored — NEVER commit secrets.h!).
// Fill in your local Wi-Fi credentials and a long random ROVER_AUTH_TOKEN.
// Use the exact same ROVER_AUTH_TOKEN in server/.env so only your laptop server can connect.

#define WIFI_SSID "YOUR_WIFI_NAME"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
#define ROVER_AUTH_TOKEN "CHANGE_ME_TO_A_LONG_RANDOM_TOKEN"

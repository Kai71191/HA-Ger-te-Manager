"""Konstanten und Vorgaben."""

from __future__ import annotations

from typing import Any

# Der technische Name bleibt, sonst müsste man die Integration neu einrichten
DOMAIN = "diagnose_ha_teilnehmer"
OLD_NAME = "Diagnose HA Teilnehmer"
NAME = "Wifi Geräte Manager"
PANEL_URL = "wifi-geraete-manager"
SIGNAL_UPDATE = f"{DOMAIN}_update"

SIGNAL = "signal"
BATTERY = "battery"
TEMPERATURE = "temperature"
CATEGORIES = (SIGNAL, BATTERY, TEMPERATURE)

CONF_INCLUDE = "include"
CONF_EXCLUDE = "exclude"
CONF_EXCLUDE_PATTERNS = "exclude_patterns"
CONF_EXCLUDE_SOURCES = "exclude_sources"
CONF_KEEP = "keep"
CONF_STEP = "step"
CONF_COLD = "cold"
CONF_WARN = "warn"
CONF_BAD = "bad"
CONF_PANEL = "panel"
CONF_ALERTS = "alerts"
CONF_TARGETS = "targets"

DEFAULTS: dict[str, dict[str, Any]] = {
    SIGNAL: {
        CONF_INCLUDE: ["*rssi*", "*strength*", "*signalstarke*", "*signalstaerke*"],
        CONF_EXCLUDE: [],
        CONF_EXCLUDE_PATTERNS: ["*garage*", "*norddach*"],
        CONF_EXCLUDE_SOURCES: [],
        CONF_KEEP: [],
        CONF_STEP: 10,
        CONF_WARN: -70,
        CONF_BAD: -80,
    },
    BATTERY: {
        CONF_INCLUDE: ["*batterie*", "*battery*"],
        CONF_EXCLUDE: [],
        CONF_EXCLUDE_PATTERNS: ["*batteriespannung*"],
        CONF_EXCLUDE_SOURCES: [],
        CONF_KEEP: [],
        CONF_STEP: 10,
        CONF_WARN: 30,
        CONF_BAD: 10,
    },
    TEMPERATURE: {
        CONF_INCLUDE: [
            "*shelly*temp*",
            "sensor.kochen_pro_3em_temperature",
            "sensor.ogemray25a_*_temperatur",
        ],
        CONF_EXCLUDE: ["sensor.shellyhtg3_temperature"],
        CONF_EXCLUDE_PATTERNS: [],
        CONF_EXCLUDE_SOURCES: [],
        CONF_KEEP: [],
        CONF_STEP: 5,
        CONF_COLD: 25,
        CONF_WARN: 40,
        CONF_BAD: 50,
    },
}

# 0 schaltet die Benachrichtigung aus
ALERT_DEFAULTS: dict[str, Any] = {
    TEMPERATURE: 55,
    BATTERY: 10,
    SIGNAL: 0,
    CONF_TARGETS: [],
}

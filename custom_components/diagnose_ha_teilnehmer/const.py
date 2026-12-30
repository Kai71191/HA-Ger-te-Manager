"""Konstanten und Vorgaben."""

from __future__ import annotations

from typing import Any

DOMAIN = "diagnose_ha_teilnehmer"
NAME = "Diagnose HA Teilnehmer"
PANEL_URL = "diagnose-ha-teilnehmer"
SIGNAL_UPDATE = f"{DOMAIN}_update"

SIGNAL = "signal"
TEMPERATURE = "temperature"
CATEGORIES = (SIGNAL, TEMPERATURE)

CONF_INCLUDE = "include"
CONF_EXCLUDE = "exclude"
CONF_EXCLUDE_PATTERNS = "exclude_patterns"
CONF_STEP = "step"
CONF_COLD = "cold"
CONF_WARN = "warn"
CONF_BAD = "bad"
CONF_PANEL = "panel"

DEFAULTS: dict[str, dict[str, Any]] = {
    SIGNAL: {
        CONF_INCLUDE: ["*rssi*", "*strength*", "*signalstarke*", "*signalstaerke*"],
        CONF_EXCLUDE: [],
        CONF_EXCLUDE_PATTERNS: ["*garage*", "*norddach*"],
        CONF_STEP: 10,
        CONF_WARN: -70,
        CONF_BAD: -80,
    },
    TEMPERATURE: {
        CONF_INCLUDE: [
            "*shelly*temp*",
            "sensor.kochen_pro_3em_temperature",
            "sensor.ogemray25a_*_temperatur",
        ],
        CONF_EXCLUDE: ["sensor.shellyhtg3_temperature"],
        CONF_EXCLUDE_PATTERNS: [],
        CONF_STEP: 5,
        CONF_COLD: 25,
        CONF_WARN: 40,
        CONF_BAD: 50,
    },
}

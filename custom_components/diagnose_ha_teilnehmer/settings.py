"""Einstellungen lesen und ändern."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry

from .const import (
    ALERT_DEFAULTS,
    CATEGORIES,
    CONF_ALERTS,
    CONF_EXCLUDE,
    CONF_EXCLUDE_SOURCES,
    CONF_KEEP,
    DEFAULTS,
)


def settings(entry: ConfigEntry) -> dict[str, dict[str, Any]]:
    """Gespeicherte Werte, ergänzt um Vorgaben."""
    return {
        category: {**DEFAULTS[category], **entry.options.get(category, {})}
        for category in CATEGORIES
    }


def alerts(entry: ConfigEntry) -> dict[str, Any]:
    """Grenzen und Ziele der Benachrichtigungen, ergänzt um Vorgaben."""
    return {**ALERT_DEFAULTS, **entry.options.get(CONF_ALERTS, {})}


def clean_patterns(patterns: list[str]) -> list[str]:
    """Leerzeichen und Doppelte entfernen, aus „garage“ wird „*garage*“."""
    result: list[str] = []
    for raw in patterns:
        if not (pattern := raw.strip().lower()):
            continue
        if "*" not in pattern and "." not in pattern:
            pattern = f"*{pattern}*"
        if pattern not in result:
            result.append(pattern)
    return result


def with_modes(entry: ConfigEntry, changes: list[dict[str, str]]) -> dict[str, Any]:
    """Optionen mit einzeln geänderten Entitäten.

    „hide“ blendet aus, „show“ zeigt trotz Muster oder Integration, „rule“
    überlässt es wieder den Mustern und Integrationen.
    """
    options = dict(entry.options)
    current = settings(entry)
    for category in {change["category"] for change in changes}:
        modes = {
            change["entity_id"]: change["mode"]
            for change in changes
            if change["category"] == category
        }
        # Nur Geändertes speichern, damit neue Vorgaben weiter ankommen
        options[category] = {
            **options.get(category, {}),
            **{
                key: [item for item in current[category][key] if item not in modes]
                + [item for item, value in modes.items() if value == mode]
                for key, mode in ((CONF_EXCLUDE, "hide"), (CONF_KEEP, "show"))
            },
        }
    return options


def with_source(
    entry: ConfigEntry, category: str, source: str, hidden: bool
) -> dict[str, Any]:
    """Optionen mit einer ganz aus- oder eingeblendeten Integration."""
    current = settings(entry)[category][CONF_EXCLUDE_SOURCES]
    sources = [item for item in current if item != source] + [source] * hidden
    values = {**entry.options.get(category, {}), CONF_EXCLUDE_SOURCES: sources}
    return {**entry.options, category: values}

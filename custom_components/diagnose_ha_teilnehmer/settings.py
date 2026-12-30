"""Einstellungen lesen und ändern."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry

from .const import CATEGORIES, CONF_EXCLUDE, DEFAULTS


def settings(entry: ConfigEntry) -> dict[str, dict[str, Any]]:
    """Gespeicherte Werte, ergänzt um Vorgaben."""
    return {
        category: {**DEFAULTS[category], **entry.options.get(category, {})}
        for category in CATEGORIES
    }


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


def with_hidden(
    entry: ConfigEntry, category: str, entity_id: str, hidden: bool
) -> dict[str, Any]:
    """Optionen mit einer aus- oder wieder eingeblendeten Entität."""
    exclude = [
        item for item in settings(entry)[category][CONF_EXCLUDE] if item != entity_id
    ]
    if hidden:
        exclude.append(entity_id)
    # Nur den Ausschluss speichern, damit neue Vorgaben weiter ankommen
    values = {**entry.options.get(category, {}), CONF_EXCLUDE: exclude}
    return {**entry.options, category: values}

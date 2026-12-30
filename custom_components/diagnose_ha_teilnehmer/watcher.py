"""Überwacht die Grenzen für Benachrichtigungen."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime, timedelta
import math
import re

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (
    ATTR_DEVICE_CLASS,
    ATTR_UNIT_OF_MEASUREMENT,
    STATE_ON,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
)
from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import (
    BATTERY,
    CATEGORIES,
    CONF_EXCLUDE,
    CONF_EXCLUDE_PATTERNS,
    CONF_EXCLUDE_SOURCES,
    CONF_INCLUDE,
    CONF_KEEP,
    CONF_TARGETS,
    DOMAIN,
    SIGNAL,
    TEMPERATURE,
)
from .notifier import async_notify
from .settings import alerts, settings

INTERVAL = timedelta(minutes=1)
# So lange muss die Grenze verletzt sein, damit kurze Ausreißer nicht stören
HOLD = {
    SIGNAL: timedelta(minutes=10),
    BATTERY: timedelta(minutes=5),
    TEMPERATURE: timedelta(minutes=1),
}
# So weit muss sich der Wert erholen, bevor er erneut gemeldet wird
MARGIN = {SIGNAL: 5, BATTERY: 5, TEMPERATURE: 3}
UNITS = {SIGNAL: "dBm", BATTERY: "%", TEMPERATURE: "°C"}
TITLES = {
    SIGNAL: "Wifi schwach: unter {}",
    BATTERY: "Batterie schwach: unter {}",
    TEMPERATURE: "Zu heiß: über {}",
}


def _matcher(patterns: list[str]) -> re.Pattern[str]:
    """Muster mit * wie in der Karte."""
    parts = (".*".join(map(re.escape, item.split("*"))) for item in patterns)
    return re.compile("|".join(parts) or r"(?!)", re.IGNORECASE)


def _source(hass: HomeAssistant, entity_id: str) -> str:
    """Integration der Entität, Zigbee2MQTT getrennt von MQTT."""
    if (entity := er.async_get(hass).async_get(entity_id)) is None:
        return ""
    if entity.device_id and (device := dr.async_get(hass).async_get(entity.device_id)):
        for identifier in device.identifiers:
            if str(identifier[1]).startswith("zigbee2mqtt_"):
                return "zigbee2mqtt"
    return entity.platform


def visible_states(
    hass: HomeAssistant, entry: ConfigEntry, category: str
) -> Iterator[State]:
    """Alle Sensoren, die auch die Karte zeigt."""
    values = settings(entry)[category]
    wanted = _matcher(values[CONF_INCLUDE])
    unwanted = _matcher(values[CONF_EXCLUDE_PATTERNS])
    domains = ["sensor", "binary_sensor"] if category == BATTERY else ["sensor"]
    for state in hass.states.async_all(domains):
        entity_id = state.entity_id
        if not wanted.fullmatch(entity_id) or entity_id in values[CONF_EXCLUDE]:
            continue
        if entity_id not in values[CONF_KEEP] and (
            unwanted.fullmatch(entity_id)
            or _source(hass, entity_id) in values[CONF_EXCLUDE_SOURCES]
        ):
            continue
        yield state


def read_value(state: State, category: str) -> float | None:
    """Messwert, oder None bei fehlendem Wert oder fremder Einheit."""
    if state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN):
        return None
    kind = state.attributes.get(ATTR_DEVICE_CLASS)
    if state.domain == "binary_sensor":
        # Meldet nur „schwach“ oder „in Ordnung“
        return (0 if state.state == STATE_ON else 100) if kind == BATTERY else None
    try:
        value = float(state.state)
    except ValueError:
        return None
    unit = state.attributes.get(ATTR_UNIT_OF_MEASUREMENT)
    fits = {
        SIGNAL: unit == "dBm" or (not unit and value < 0),
        BATTERY: unit == "%" and kind in (None, BATTERY),
        TEMPERATURE: str(unit or "").startswith("°"),
    }
    return value if fits[category] and math.isfinite(value) else None


def _text(value: float, unit: str) -> str:
    return f"{round(value, 1):g} {unit}".replace(".", ",")


class Watcher:
    """Prüft jede Minute und meldet jede Überschreitung einmal."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        """Noch nichts prüfen."""
        self._hass = hass
        self._entry = entry
        self._store: Store[dict[str, list[str]]] = Store(hass, 1, DOMAIN)
        self._since: dict[tuple[str, str], datetime] = {}
        self._reported: dict[str, set[str]] = {}

    async def async_start(self) -> None:
        """Bereits Gemeldetes laden, damit ein Neustart nichts wiederholt."""
        stored = await self._store.async_load() or {}
        self._reported = {
            category: set(stored.get(category, [])) for category in CATEGORIES
        }
        self._entry.async_on_unload(
            async_track_time_interval(
                self._hass, self._async_check, INTERVAL, cancel_on_shutdown=True
            )
        )

    async def _async_check(self, now: datetime) -> None:
        if not self._hass.is_running:
            return
        options = alerts(self._entry)
        before = {category: set(ids) for category, ids in self._reported.items()}
        messages = []
        for category in CATEGORIES:
            if not (limit := options[category]):
                self._reported[category].clear()
                self._since = {k: v for k, v in self._since.items() if k[0] != category}
            elif lines := self._new_alerts(category, limit, now):
                title = TITLES[category].format(_text(limit, UNITS[category]))
                messages.append((title, "\n".join(lines)))
        if self._reported != before:
            await self._store.async_save(
                {category: sorted(ids) for category, ids in self._reported.items()}
            )
        for title, message in messages:
            await async_notify(self._hass, options[CONF_TARGETS], title, message)

    def _new_alerts(self, category: str, limit: float, now: datetime) -> list[str]:
        """Zeilen für alles, was die Grenze neu und lange genug verletzt."""
        reported = self._reported[category]
        sign = 1 if category == TEMPERATURE else -1
        found = []
        for state in visible_states(self._hass, self._entry, category):
            entity_id = state.entity_id
            key = (category, entity_id)
            if (value := read_value(state, category)) is None:
                self._since.pop(key, None)
                continue
            over = (value - limit) * sign
            if over <= 0:
                self._since.pop(key, None)
                full = category == BATTERY and value >= 100
                if over <= -MARGIN[category] or full:
                    reported.discard(entity_id)
            elif entity_id not in reported:
                if now - self._since.setdefault(key, now) < HOLD[category]:
                    continue
                del self._since[key]
                reported.add(entity_id)
                found.append((-over, state.name, self._describe(state, value)))
        return [f"- {name}: {text}" for _, name, text in sorted(found)]

    @staticmethod
    def _describe(state: State, value: float) -> str:
        if state.domain == "binary_sensor":
            return "meldet schwache Batterie"
        unit = state.attributes.get(ATTR_UNIT_OF_MEASUREMENT) or "dBm"
        return _text(value, unit)

"""Wifi, Batterie und Temperatur aller Geräte, gruppiert und gefiltert."""

from __future__ import annotations

from pathlib import Path

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import (
    CONF_BAD,
    CONF_PANEL,
    CONF_WARN,
    DOMAIN,
    NAME,
    OLD_NAME,
    PANEL_URL,
    SIGNAL_UPDATE,
    TEMPERATURE,
)
from .settings import settings
from .watcher import Watcher
from .websocket import ws_modes, ws_source, ws_subscribe

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
SCRIPT_URL = f"/{DOMAIN}_static/karte.js"


async def _async_script_url(hass: HomeAssistant) -> str:
    """Adresse mit Version, damit Browser nach einem Update neu laden."""
    return f"{SCRIPT_URL}?v={(await async_get_integration(hass, DOMAIN)).version}"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Karte und Schnittstelle bereitstellen."""
    script = Path(__file__).parent / "frontend" / "karte.js"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(SCRIPT_URL, str(script), False)]
    )
    frontend.add_extra_js_url(hass, await _async_script_url(hass))
    for command in (ws_subscribe, ws_modes, ws_source):
        websocket_api.async_register_command(hass, command)
    return True


async def async_migrate_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Grenzen aus 1.0.0 und den früheren Namen übernehmen."""
    if entry.version == 1 and entry.minor_version < 2:
        options = dict(entry.options)
        stored = options.get(TEMPERATURE, {})
        if stored.get(CONF_WARN) == stored.get(CONF_BAD) == 40:
            options[TEMPERATURE] = {**stored, CONF_BAD: 50}
        hass.config_entries.async_update_entry(entry, options=options, minor_version=2)
    if entry.version == 1 and entry.minor_version < 3:
        title = NAME if entry.title == OLD_NAME else entry.title
        hass.config_entries.async_update_entry(entry, title=title, minor_version=3)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Integration starten."""
    entry.async_on_unload(entry.add_update_listener(_async_updated))
    await _async_updated(hass, entry)
    await Watcher(hass, entry).async_start()
    return True


async def _async_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Geänderte Einstellungen sofort anzeigen."""
    wanted = entry.options.get(CONF_PANEL, True)
    shown = PANEL_URL in hass.data.get(frontend.DATA_PANELS, {})
    if wanted and not shown:
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=PANEL_URL,
            webcomponent_name="wifi-geraete-manager-panel",
            sidebar_title=NAME,
            sidebar_icon="mdi:access-point-network",
            module_url=await _async_script_url(hass),
        )
    elif shown and not wanted:
        frontend.async_remove_panel(hass, PANEL_URL)
    async_dispatcher_send(hass, SIGNAL_UPDATE, settings(entry))


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Integration beenden."""
    frontend.async_remove_panel(hass, PANEL_URL, warn_if_unknown=False)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Gespeicherte Meldungen mit löschen."""
    await Store(hass, 1, DOMAIN).async_remove()

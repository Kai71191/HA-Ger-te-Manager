"""Verbindung zwischen Karte und Integration."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import CATEGORIES, DOMAIN, SIGNAL_UPDATE
from .settings import settings, with_modes, with_source


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@callback
def ws_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Einstellungen liefern und bei jeder Änderung erneut senden."""
    if not (entries := hass.config_entries.async_loaded_entries(DOMAIN)):
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "Integration ist nicht geladen"
        )
        return

    @callback
    def push(data: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], data))

    # Über den Dispatcher, damit die Karte auch ein Neuladen übersteht
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, SIGNAL_UPDATE, push
    )
    connection.send_result(msg["id"])
    push(settings(entries[0]))


@callback
def _save(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    change: Callable[[ConfigEntry], dict[str, Any]],
) -> None:
    """Geänderte Optionen speichern, die Karten erfahren es über den Dispatcher."""
    if not (entries := hass.config_entries.async_loaded_entries(DOMAIN)):
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "Integration ist nicht geladen"
        )
        return
    hass.config_entries.async_update_entry(entries[0], options=change(entries[0]))
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/modes",
        vol.Required("changes"): [
            {
                vol.Required("category"): vol.In(CATEGORIES),
                vol.Required("entity_id"): cv.entity_id,
                vol.Required("mode"): vol.In(("hide", "show", "rule")),
            }
        ],
    }
)
@websocket_api.require_admin
@callback
def ws_modes(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Einzelne Entitäten aus- oder einblenden."""
    _save(hass, connection, msg, lambda entry: with_modes(entry, msg["changes"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/source",
        vol.Required("category"): vol.In(CATEGORIES),
        vol.Required("source"): cv.string,
        vol.Required("hidden"): bool,
    }
)
@websocket_api.require_admin
@callback
def ws_source(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Eine ganze Integration aus- oder einblenden."""
    _save(
        hass,
        connection,
        msg,
        lambda entry: with_source(entry, msg["category"], msg["source"], msg["hidden"]),
    )

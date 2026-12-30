"""Verbindung zwischen Karte und Integration."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import CATEGORIES, DOMAIN, SIGNAL_UPDATE
from .settings import settings, with_hidden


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


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/hide",
        vol.Required("category"): vol.In(CATEGORIES),
        vol.Required("entity_id"): cv.entity_id,
        vol.Required("hidden"): bool,
    }
)
@websocket_api.require_admin
@callback
def ws_hide(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Eine Entität aus- oder wieder einblenden."""
    if not (entries := hass.config_entries.async_loaded_entries(DOMAIN)):
        connection.send_error(
            msg["id"], websocket_api.ERR_NOT_FOUND, "Integration ist nicht geladen"
        )
        return
    hass.config_entries.async_update_entry(
        entries[0],
        options=with_hidden(
            entries[0], msg["category"], msg["entity_id"], msg["hidden"]
        ),
    )
    connection.send_result(msg["id"])

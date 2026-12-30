"""Benachrichtigungen verschicken."""

from __future__ import annotations

import logging

import voluptuous as vol

from homeassistant.components import persistent_notification
from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

_LOGGER = logging.getLogger(__name__)
PREFIX_ENTITY = "entity:"
PREFIX_SERVICE = "service:"


def available_targets(hass: HomeAssistant) -> list[tuple[str, str]]:
    """Auswählbare Ziele als Paare aus Wert und Beschriftung."""
    services = sorted(
        name
        for name in hass.services.async_services_for_domain("notify")
        if name not in ("send_message", "persistent_notification")
    )
    targets = [(f"{PREFIX_SERVICE}{name}", f"notify.{name}") for name in services]
    return targets + sorted(
        (f"{PREFIX_ENTITY}{state.entity_id}", f"{state.name} (Entität)")
        for state in hass.states.async_all("notify")
    )


async def async_notify(
    hass: HomeAssistant, targets: list[str], title: str, message: str
) -> None:
    """Meldung verschicken, ohne erreichbares Ziel in Home Assistant anzeigen."""
    sent = False
    for target in targets:
        data = {"title": title, "message": message}
        if target.startswith(PREFIX_ENTITY):
            service = "send_message"
            data[ATTR_ENTITY_ID] = target.removeprefix(PREFIX_ENTITY)
        else:
            service = target.removeprefix(PREFIX_SERVICE)
        try:
            await hass.services.async_call("notify", service, data, blocking=True)
            sent = True
        except (HomeAssistantError, vol.Invalid, TimeoutError) as err:
            _LOGGER.warning("Benachrichtigung an %s fehlgeschlagen: %s", target, err)
    if not sent:
        persistent_notification.async_create(hass, message, title)

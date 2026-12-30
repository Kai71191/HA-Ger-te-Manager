"""Gemeinsames für die Tests."""

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.setup import async_setup_component

DOMAIN = "diagnose_ha_teilnehmer"


@pytest.fixture(autouse=True)
def _custom(enable_custom_integrations):
    """Eigene Integration laden."""


@pytest.fixture
async def entry(hass):
    """Eingerichtete Integration mit Vorgaben."""
    assert await async_setup_component(hass, "http", {})
    entry = MockConfigEntry(domain=DOMAIN, title="Diagnose HA Teilnehmer")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry

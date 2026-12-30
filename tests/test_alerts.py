"""Benachrichtigungen bei verletzten Grenzen."""

from datetime import timedelta

import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
    async_mock_service,
)

from homeassistant.helpers import entity_registry as er

from custom_components.diagnose_ha_teilnehmer.settings import alerts
from custom_components.diagnose_ha_teilnehmer.watcher import visible_states

DOMAIN = "diagnose_ha_teilnehmer"
HOT = "sensor.shelly_a_temperature"
LOW_BATTERIES = """- Rauchmelder: meldet schwache Batterie
- sensor.b_battery: 3 %
- sensor.a_battery: 9 %"""


class House:
    """Setzt Werte, lässt Zeit vergehen und sammelt Meldungen."""

    def __init__(self, hass, entry, freezer):
        self.hass, self.entry, self.freezer = hass, entry, freezer
        self.calls = async_mock_service(hass, "notify", "handy")

    def limits(self, **values):
        self.hass.config_entries.async_update_entry(
            self.entry,
            options={
                **self.entry.options,
                "alerts": {"targets": ["service:handy"], **values},
            },
        )

    def temp(self, value, entity_id=HOT):
        self.hass.states.async_set(
            entity_id, value, {"unit_of_measurement": "°C", "friendly_name": entity_id}
        )

    def battery(self, value, entity_id="sensor.a_battery"):
        self.hass.states.async_set(
            entity_id,
            value,
            {
                "unit_of_measurement": "%",
                "device_class": "battery",
                "friendly_name": entity_id,
            },
        )

    async def wait(self, minutes=3):
        """Neue Meldungen nach so vielen Minuten."""
        start = len(self.calls)
        for _ in range(minutes):
            self.freezer.tick(timedelta(minutes=1))
            async_fire_time_changed(self.hass)
            await self.hass.async_block_till_done(wait_background_tasks=True)
        return [
            (call.data["title"], call.data["message"]) for call in self.calls[start:]
        ]


@pytest.fixture
async def house(hass, entry, freezer):
    house = House(hass, entry, freezer)
    house.limits()
    await hass.async_block_till_done()
    return house


async def test_meldet_einmal_und_erst_nach_erholung_wieder(house):
    house.temp(55)
    assert not await house.wait()
    house.temp(56.24)
    assert await house.wait() == [("Zu heiß: über 55 °C", f"- {HOT}: 56,2 °C")]
    house.temp(60)
    assert not await house.wait()
    # Knapp unter der Grenze gilt noch nicht als erholt
    house.temp(54)
    await house.wait()
    house.temp(56)
    assert not await house.wait()
    house.temp(52)
    await house.wait()
    house.temp(56)
    assert len(await house.wait()) == 1


async def test_kurzer_ausreisser_stoert_nicht(house):
    house.battery(0)
    assert not await house.wait(4)
    house.battery(80)
    await house.wait(1)
    house.battery(0)
    assert not await house.wait(4)
    assert len(await house.wait(3)) == 1


async def test_mehrere_geraete_in_einer_meldung(house):
    house.battery(3, "sensor.b_battery")
    house.battery(9)
    house.battery(10, "sensor.c_battery")
    house.hass.states.async_set(
        "binary_sensor.rauchmelder_battery_low",
        "on",
        {"device_class": "battery", "friendly_name": "Rauchmelder"},
    )
    assert await house.wait(8) == [
        (
            "Batterie schwach: unter 10 %",
            LOW_BATTERIES,
        )
    ]


async def test_null_schaltet_aus(house):
    house.limits(temperature=0, battery=0)
    house.temp(90)
    house.battery(1)
    house.hass.states.async_set("sensor.x_rssi", "-99", {"unit_of_measurement": "dBm"})
    assert not await house.wait(15)
    house.limits(temperature=0, battery=0, signal=-85)
    assert await house.wait(12) == [
        ("Wifi schwach: unter -85 dBm", "- x rssi: -99 dBm")
    ]


async def test_neustart_wiederholt_nichts(house):
    house.temp(70)
    assert len(await house.wait()) == 1
    assert await house.hass.config_entries.async_reload(house.entry.entry_id)
    assert not await house.wait()


async def test_nicht_erreichbar_und_ausgeblendet(house):
    house.temp("unavailable")
    house.temp(80, "sensor.shellyhtg3_temperature")
    assert not await house.wait()


async def test_ohne_ziel_in_home_assistant(hass, house):
    house.limits(targets=["service:gibt_es_nicht"])
    house.temp(70)
    assert not await house.wait()
    notes = hass.data["persistent_notification"].values()
    assert [note["title"] for note in notes] == ["Zu heiß: über 55 °C"]


async def test_gleiche_auswahl_wie_die_karte(hass, entry):
    registry = er.async_get(hass)
    owner = MockConfigEntry(domain="matter")
    owner.add_to_hass(hass)
    for name in ("a", "b", "c"):
        registry.async_get_or_create(
            "sensor", "matter", name, suggested_object_id=f"{name}_battery"
        )
    for name in ("a", "b", "c", "d", "garage"):
        hass.states.async_set(f"sensor.{name}_battery", "50", {})
    hass.config_entries.async_update_entry(
        entry,
        options={
            "battery": {
                "exclude": ["sensor.c_battery"],
                "exclude_patterns": ["*garage*"],
                "exclude_sources": ["matter"],
                "keep": ["sensor.b_battery", "sensor.c_battery"],
            }
        },
    )
    shown = {state.entity_id for state in visible_states(hass, entry, "battery")}
    assert shown == {"sensor.b_battery", "sensor.d_battery"}


async def test_einstellungen_und_testnachricht(hass, entry):
    calls = async_mock_service(hass, "notify", "handy")
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    form = await hass.config_entries.options.async_configure(
        flow["flow_id"], {"next_step_id": "alerts"}
    )
    await hass.config_entries.options.async_configure(
        form["flow_id"],
        {
            "temperature": 60,
            "battery": 0,
            "signal": -90,
            "targets": ["service:handy"],
            "test": True,
        },
    )
    await hass.async_block_till_done()
    assert alerts(entry) == {
        "temperature": 60,
        "battery": 0,
        "signal": -90,
        "targets": ["service:handy"],
    }
    assert "Testnachricht" in calls[0].data["message"]

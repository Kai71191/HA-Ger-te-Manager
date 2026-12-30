"""Einrichtung, Filter und Verbindung zur Karte."""

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.components.frontend import DATA_PANELS
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.setup import async_setup_component

from custom_components.diagnose_ha_teilnehmer.const import DEFAULTS, PANEL_URL
from custom_components.diagnose_ha_teilnehmer.settings import clean_patterns, settings

DOMAIN = "diagnose_ha_teilnehmer"
FORM = {
    "exclude": ["sensor.a_rssi"],
    "exclude_patterns": ["garage"],
    "include": ["*rssi*"],
    "step": 5,
    "warn": -65,
    "bad": -75,
}


async def _open(hass, entry, step):
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    assert flow["type"] is FlowResultType.MENU
    return await hass.config_entries.options.async_configure(
        flow["flow_id"], {"next_step_id": step}
    )


async def test_einrichtung_nur_einmal(hass, entry):
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": "user"}
    )
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "single_instance_allowed"


async def test_seitenleiste(hass, entry):
    assert PANEL_URL in hass.data[DATA_PANELS]
    for wanted in (False, True):
        form = await _open(hass, entry, "display")
        await hass.config_entries.options.async_configure(
            form["flow_id"], {"panel": wanted}
        )
        await hass.async_block_till_done()
        assert (PANEL_URL in hass.data[DATA_PANELS]) is wanted
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert PANEL_URL not in hass.data[DATA_PANELS]
    assert await hass.config_entries.async_setup(entry.entry_id)
    assert PANEL_URL in hass.data[DATA_PANELS]


async def test_optionen_aendern_nur_ihren_bereich(hass, entry):
    form = await _open(hass, entry, "signal")
    result = await hass.config_entries.options.async_configure(form["flow_id"], FORM)
    assert result["type"] is FlowResultType.CREATE_ENTRY
    values = settings(entry)
    assert values["signal"] == {**FORM, "exclude_patterns": ["*garage*"]}
    assert values["temperature"] == DEFAULTS["temperature"]


@pytest.mark.parametrize(
    ("step", "change", "error"),
    [
        ("signal", {"bad": -60}, {"bad": "order"}),
        ("signal", {"include": [" "]}, {"include": "empty"}),
        ("temperature", {"cold": 25, "warn": 50, "bad": 40}, {"bad": "order"}),
        ("temperature", {"cold": 45, "warn": 40, "bad": 50}, {"cold": "cold"}),
    ],
)
async def test_falsche_eingaben(hass, entry, step, change, error):
    form = await _open(hass, entry, step)
    result = await hass.config_entries.options.async_configure(
        form["flow_id"], {**FORM, **change}
    )
    assert result["errors"] == error


async def test_leere_filter_bleiben_leer(hass, entry):
    form = await _open(hass, entry, "temperature")
    await hass.config_entries.options.async_configure(
        form["flow_id"],
        {"include": ["*temp*"], "step": 5, "cold": 20, "warn": 40, "bad": 60},
    )
    values = settings(entry)["temperature"]
    assert values["exclude"] == values["exclude_patterns"] == []


@pytest.mark.parametrize(
    ("stored", "bad"),
    [({}, 50), ({"warn": 40, "bad": 40}, 50), ({"warn": 40, "bad": 60}, 60)],
)
async def test_update_von_1_0_0(hass, stored, bad):
    assert await async_setup_component(hass, "http", {})
    old = MockConfigEntry(
        domain=DOMAIN,
        minor_version=1,
        title="Diagnose HA Teilnehmer",
        options={"temperature": {"exclude": ["sensor.x"], **stored}},
    )
    old.add_to_hass(hass)
    assert await hass.config_entries.async_setup(old.entry_id)
    values = settings(old)["temperature"]
    assert (values["cold"], values["warn"], values["bad"]) == (25, 40, bad)
    assert values["exclude"] == ["sensor.x"]
    assert old.title == "Wifi Geräte Manager"


async def test_eigener_titel_bleibt(hass):
    assert await async_setup_component(hass, "http", {})
    old = MockConfigEntry(domain=DOMAIN, minor_version=2, title="Funk")
    old.add_to_hass(hass)
    assert await hass.config_entries.async_setup(old.entry_id)
    assert old.title == "Funk"


def test_muster_bereinigen():
    assert clean_patterns([" Garage ", "*garage*", "", "sensor.x", "*a*"]) == [
        "*garage*",
        "sensor.x",
        "*a*",
    ]


async def test_karte_bekommt_aenderungen(hass, entry, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe"})
    assert (await client.receive_json())["success"]
    assert (await client.receive_json())["event"] == DEFAULTS

    for hidden, expected in ((True, ["sensor.a_rssi"]), (False, [])):
        await client.send_json_auto_id(
            {
                "type": f"{DOMAIN}/hide",
                "category": "signal",
                "entity_id": "sensor.a_rssi",
                "hidden": hidden,
            }
        )
        messages = [await client.receive_json() for _ in range(2)]
        event = next(m for m in messages if m["type"] == "event")["event"]
        assert event["signal"]["exclude"] == expected
        assert event["temperature"] == DEFAULTS["temperature"]
    # Zweimal ausblenden darf nichts doppelt eintragen
    assert DEFAULTS["signal"]["exclude"] == []


async def test_nur_administratoren_blenden_aus(
    hass, entry, hass_ws_client, hass_admin_user
):
    hass_admin_user.groups = []
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {
            "type": f"{DOMAIN}/hide",
            "category": "signal",
            "entity_id": "sensor.a_rssi",
            "hidden": True,
        }
    )
    assert (await client.receive_json())["error"]["code"] == "unauthorized"
    assert "signal" not in entry.options


async def test_ohne_integration(hass, entry, hass_ws_client):
    client = await hass_ws_client(hass)
    await hass.config_entries.async_unload(entry.entry_id)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe"})
    assert (await client.receive_json())["error"]["code"] == "not_found"

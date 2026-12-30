"""Einrichtung, Ausschlussfilter, Gruppen und Grenzwerte."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    BooleanSelector,
    EntitySelector,
    EntitySelectorConfig,
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
)

from .const import (
    BATTERY,
    CONF_ALERTS,
    CONF_BAD,
    CONF_COLD,
    CONF_EXCLUDE,
    CONF_EXCLUDE_PATTERNS,
    CONF_INCLUDE,
    CONF_KEEP,
    CONF_PANEL,
    CONF_STEP,
    CONF_TARGETS,
    CONF_WARN,
    DOMAIN,
    NAME,
    SIGNAL,
    TEMPERATURE,
)
from .notifier import available_targets, async_notify
from .settings import alerts, clean_patterns, settings

CONF_TEST = "test"


def _number(low: int, high: int, unit: str) -> NumberSelector:
    return NumberSelector(
        NumberSelectorConfig(
            min=low,
            max=high,
            step=1,
            unit_of_measurement=unit,
            mode=NumberSelectorMode.BOX,
        )
    )


def _schema(
    domains: list[str],
    step: NumberSelector,
    limit: NumberSelector,
    limits: tuple[str, ...] = (CONF_WARN, CONF_BAD),
) -> vol.Schema:
    patterns = TextSelector(TextSelectorConfig(multiple=True))
    return vol.Schema(
        {
            vol.Optional(CONF_EXCLUDE): EntitySelector(
                EntitySelectorConfig(domain=domains, multiple=True)
            ),
            vol.Optional(CONF_EXCLUDE_PATTERNS): patterns,
            vol.Optional(CONF_INCLUDE): patterns,
            vol.Required(CONF_STEP): step,
            **{vol.Required(key): limit for key in limits},
        }
    )


_SCHEMAS = {
    SIGNAL: _schema(["sensor"], _number(2, 50, "dBm"), _number(-120, 0, "dBm")),
    BATTERY: _schema(
        ["sensor", "binary_sensor"], _number(5, 50, "%"), _number(0, 100, "%")
    ),
    TEMPERATURE: _schema(
        ["sensor"],
        _number(1, 50, "°"),
        _number(-50, 300, "°"),
        (CONF_COLD, CONF_WARN, CONF_BAD),
    ),
}


class ManagerConfigFlow(ConfigFlow, domain=DOMAIN):
    """Ersteinrichtung."""

    VERSION = 1
    MINOR_VERSION = 3

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> ManagerOptionsFlow:
        """Einstellungen später ändern."""
        return ManagerOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Mit den Vorgaben anlegen."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title=NAME, data={})


class ManagerOptionsFlow(OptionsFlow):
    """Filter und Darstellung ändern."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Bereich wählen."""
        return self.async_show_menu(
            step_id="init",
            menu_options=[SIGNAL, BATTERY, TEMPERATURE, CONF_ALERTS, "display"],
        )

    async def async_step_signal(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Signalstärke."""
        return self._category(SIGNAL, user_input)

    async def async_step_battery(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Batterie."""
        return self._category(BATTERY, user_input)

    async def async_step_temperature(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Temperatur."""
        return self._category(TEMPERATURE, user_input)

    def _category(
        self, category: str, user_input: dict[str, Any] | None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        options = self.config_entry.options
        current = settings(self.config_entry)[category]
        if user_input is not None:
            data = {
                CONF_EXCLUDE: user_input.get(CONF_EXCLUDE, []),
                CONF_EXCLUDE_PATTERNS: clean_patterns(
                    user_input.get(CONF_EXCLUDE_PATTERNS, [])
                ),
                CONF_INCLUDE: clean_patterns(user_input.get(CONF_INCLUDE, [])),
                **{
                    key: int(user_input[key])
                    for key in (CONF_STEP, CONF_COLD, CONF_WARN, CONF_BAD)
                    if key in user_input
                },
            }
            # Bei Wifi und Batterie ist weniger schlechter, bei der Temperatur mehr
            low, high = data[CONF_WARN], data[CONF_BAD]
            if category != TEMPERATURE:
                low, high = high, low
            if not data[CONF_INCLUDE]:
                errors[CONF_INCLUDE] = "empty"
            if low > high:
                errors[CONF_BAD] = "order"
            if data.get(CONF_COLD, data[CONF_WARN]) > data[CONF_WARN]:
                errors[CONF_COLD] = "cold"
            if not errors:
                # Was nur die Karte einstellt, bleibt dabei erhalten
                data[CONF_KEEP] = [
                    item
                    for item in current[CONF_KEEP]
                    if item not in data[CONF_EXCLUDE]
                ]
                return self.async_create_entry(
                    data={**options, category: {**options.get(category, {}), **data}}
                )
        return self.async_show_form(
            step_id=category,
            data_schema=self.add_suggested_values_to_schema(
                _SCHEMAS[category],
                current if user_input is None else user_input,
            ),
            errors=errors,
        )

    async def async_step_alerts(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Benachrichtigungen, 0 schaltet eine Grenze aus."""
        current = alerts(self.config_entry)
        if user_input is not None:
            data = {key: int(user_input[key]) for key in (TEMPERATURE, BATTERY, SIGNAL)}
            data[CONF_TARGETS] = user_input.get(CONF_TARGETS, [])
            if user_input[CONF_TEST]:
                message = "Testnachricht: Die Benachrichtigung funktioniert."
                await async_notify(self.hass, data[CONF_TARGETS], NAME, message)
            return self.async_create_entry(
                data={**self.config_entry.options, CONF_ALERTS: data}
            )
        targets = dict(available_targets(self.hass))
        for value in current[CONF_TARGETS]:
            # Ein zurzeit fehlendes Ziel soll beim Speichern nicht verloren gehen
            targets.setdefault(value, value.split(":", 1)[-1])
        schema = vol.Schema(
            {
                vol.Required(TEMPERATURE): _number(0, 300, "°"),
                vol.Required(BATTERY): _number(0, 100, "%"),
                vol.Required(SIGNAL): _number(-120, 0, "dBm"),
                vol.Optional(CONF_TARGETS): SelectSelector(
                    SelectSelectorConfig(
                        options=[
                            SelectOptionDict(value=value, label=label)
                            for value, label in targets.items()
                        ],
                        multiple=True,
                        mode=SelectSelectorMode.DROPDOWN,
                    )
                ),
                vol.Required(CONF_TEST, default=False): BooleanSelector(),
            }
        )
        return self.async_show_form(
            step_id=CONF_ALERTS,
            data_schema=self.add_suggested_values_to_schema(schema, current),
        )

    async def async_step_display(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Seitenleiste."""
        options = self.config_entry.options
        if user_input is not None:
            return self.async_create_entry(data={**options, **user_input})
        return self.async_show_form(
            step_id="display",
            data_schema=vol.Schema(
                {
                    vol.Required(
                        CONF_PANEL, default=options.get(CONF_PANEL, True)
                    ): BooleanSelector()
                }
            ),
        )

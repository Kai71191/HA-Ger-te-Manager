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
    TextSelector,
    TextSelectorConfig,
)

from .const import (
    CONF_BAD,
    CONF_COLD,
    CONF_EXCLUDE,
    CONF_EXCLUDE_PATTERNS,
    CONF_INCLUDE,
    CONF_PANEL,
    CONF_STEP,
    CONF_WARN,
    DOMAIN,
    NAME,
    SIGNAL,
    TEMPERATURE,
)
from .settings import clean_patterns, settings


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
    step: NumberSelector, limit: NumberSelector, limits: tuple[str, ...]
) -> vol.Schema:
    patterns = TextSelector(TextSelectorConfig(multiple=True))
    return vol.Schema(
        {
            vol.Optional(CONF_EXCLUDE): EntitySelector(
                EntitySelectorConfig(domain="sensor", multiple=True)
            ),
            vol.Optional(CONF_EXCLUDE_PATTERNS): patterns,
            vol.Optional(CONF_INCLUDE): patterns,
            vol.Required(CONF_STEP): step,
            **{vol.Required(key): limit for key in limits},
        }
    )


_SCHEMAS = {
    SIGNAL: _schema(
        _number(2, 50, "dBm"), _number(-120, 0, "dBm"), (CONF_WARN, CONF_BAD)
    ),
    TEMPERATURE: _schema(
        _number(1, 50, "°"), _number(-50, 300, "°"), (CONF_COLD, CONF_WARN, CONF_BAD)
    ),
}


class DiagnoseConfigFlow(ConfigFlow, domain=DOMAIN):
    """Ersteinrichtung."""

    VERSION = 1
    MINOR_VERSION = 2

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> DiagnoseOptionsFlow:
        """Einstellungen später ändern."""
        return DiagnoseOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Mit den Vorgaben anlegen."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title=NAME, data={})


class DiagnoseOptionsFlow(OptionsFlow):
    """Filter und Darstellung ändern."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Bereich wählen."""
        return self.async_show_menu(
            step_id="init", menu_options=[SIGNAL, TEMPERATURE, "display"]
        )

    async def async_step_signal(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Signalstärke."""
        return self._category(SIGNAL, user_input)

    async def async_step_temperature(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Temperatur."""
        return self._category(TEMPERATURE, user_input)

    def _category(
        self, category: str, user_input: dict[str, Any] | None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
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
            # Bei der Signalstärke ist weniger schlechter, bei der Temperatur mehr
            low, high = data[CONF_WARN], data[CONF_BAD]
            if category == SIGNAL:
                low, high = high, low
            if not data[CONF_INCLUDE]:
                errors[CONF_INCLUDE] = "empty"
            if low > high:
                errors[CONF_BAD] = "order"
            if data.get(CONF_COLD, data[CONF_WARN]) > data[CONF_WARN]:
                errors[CONF_COLD] = "cold"
            if not errors:
                return self.async_create_entry(
                    data={**self.config_entry.options, category: data}
                )
        return self.async_show_form(
            step_id=category,
            data_schema=self.add_suggested_values_to_schema(
                _SCHEMAS[category],
                settings(self.config_entry)[category]
                if user_input is None
                else user_input,
            ),
            errors=errors,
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

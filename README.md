# Wifi Geräte Manager für Home Assistant

Zeigt die Signalstärke (WLAN, Bluetooth) und die Temperatur deiner Geräte in aufklappbaren Gruppen mit Zähler. Getestet mit Home Assistant 2026.10.4 und 2026.12.4.

![Karten für Signalstärke und Temperatur (Beispieldaten)](docs/vorschau.png)

- **Gruppen mit Zähler:** zum Beispiel -80 bis -89 dBm oder 40 bis 45 °C, die schlechtesten Werte stehen oben
- **Zähler oben antippen:** zeigt nur schwache, heiße oder nicht erreichbare Teilnehmer
- **Suche:** nach Name, Bereich oder Entität
- **Ausschlussfilter:** getrennt für Signalstärke und Temperatur, einzeln oder per Muster
- **Seite in der Seitenleiste** und **Karte fürs Dashboard**

Die Integration legt keine Entitäten an und schreibt nichts in die Datenbank. Benötigt Home Assistant 2026.10 oder neuer.

## Installation

### Über den Marketplace

1. **Einstellungen > Marketplace** öffnen und oben rechts **Über Link hinzufügen** wählen.
2. `https://github.com/Kai71191/HA-Ger-te-Manager` einfügen und hinzufügen.
3. „Wifi Geräte Manager“ installieren und Home Assistant neu starten.
4. **Einstellungen > Geräte & Dienste > Integration hinzufügen** öffnen und „Wifi Geräte Manager“ auswählen.

In Home Assistant 2026.10 heißt der Marketplace noch HACS.

### Von Hand

Den Ordner `custom_components/diagnose_ha_teilnehmer` (früherer Name der Integration) nach `/config/custom_components/` kopieren und Home Assistant neu starten, dann weiter mit Schritt 4.

## Karte

Im Dashboard **Karte hinzufügen** und „Wifi Geräte Manager“ wählen, oder als YAML:

```yaml
type: custom:wifi-geraete-manager-card
ansicht: signal      # alle, signal oder temperatur
titel: Signalstärken # optional, "" blendet die Überschrift aus
offen: false         # true: Gruppen sind anfangs aufgeklappt
filter: true         # false: kein Ausblenden in der Karte
```

Ein Tippen auf ein Gerät öffnet dessen Verlauf. Karten mit dem früheren Namen `custom:diagnose-ha-teilnehmer-card` funktionieren weiter.

## Geräte ausblenden

**In der Karte:** das durchgestrichene Auge neben einem Gerät antippen. Am Computer erscheint es, wenn die Maus auf der Zeile steht. Im Reiter „Ausblenden“ stehen alle gefundenen Sensoren, dort lassen sie sich auch wieder einblenden. Beides sehen nur Administratoren.

**In den Einstellungen:** **Einstellungen > Geräte & Dienste > Wifi Geräte Manager** öffnen und das Zahnrad antippen.

| Einstellung | Signalstärke | Temperatur | Bedeutung |
| --- | --- | --- | --- |
| Entitäten ausblenden | leer | `sensor.shellyhtg3_temperature` | Einzelne Entitäten, die nicht erscheinen sollen |
| Ausschluss-Muster | `*garage*`, `*norddach*` | leer | Blendet alles aus, was passt. `garage` wird zu `*garage*` |
| Such-Muster | `*rssi*`, `*strength*`, `*signalstarke*`, `*signalstaerke*` | `*shelly*temp*`, `sensor.kochen_pro_3em_temperature`, `sensor.ogemray25a_*_temperatur` | Welche Sensoren gezeigt werden |
| Größe der Gruppen | 10 dBm | 5 ° | Schrittweite |
| Kalt unter | entfällt | 25 ° | Darunter blau |
| Mittel ab / Warm ab | -70 dBm | 40 ° | Ab hier gelb |
| Schwach ab / Heiß ab | -80 dBm | 50 ° | Ab hier rot |

- Der Ausschluss geht immer vor.
- Dazwischen ist alles grün. Sind die gelbe und die rote Grenze gleich, entfällt Gelb.
- Ein Wert genau auf der Grenze gehört bei der Temperatur zur höheren Gruppe: 45,0 °C steht in 45 bis 50 °C.
- „Nicht erreichbar“ sammelt Sensoren ohne Wert, „Ohne dBm-Wert“ solche mit anderer Einheit, zum Beispiel Prozent.
- Die Einstellungen gelten für alle Karten und die Seitenleiste. Diese lässt sich über das Zahnrad abschalten.

## Gestaltung

Aufbau und Aussehen lehnen sich an [Zigbee2MQTT Manager](https://github.com/Meine-smarte-Welt/zigbee2mqtt_manager) und [Matter Manager](https://github.com/Meine-smarte-Welt/matter_manager) an. Farben und Schrift kommen aus deinem Home-Assistant-Design.

## Entwicklung

```bash
pip install pytest-homeassistant-custom-component
pytest
```

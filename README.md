# Wifi Geräte Manager für Home Assistant

Zeigt Wifi-Signal, Batteriestand und Temperatur deiner Geräte in einer Liste, eine Zeile pro Gerät. Getestet mit Home Assistant 2026.12.4.

![Liste nach Wifi sortiert (Beispieldaten)](docs/vorschau.png)

- **Sortieren nach Wifi, Batterie oder Temperatur:** über die Reiter oben. Die anderen Werte des Geräts stehen daneben, auf dem Handy darunter
- **Gruppen mit Zähler:** zum Beispiel -80 bis -89 dBm, 21 bis 30 % oder 40 bis 45 °C, die schlechtesten Werte stehen oben
- **Zähler oben antippen:** zeigt nur schwache, fast leere, heiße, kalte oder nicht erreichbare Geräte
- **Suche:** nach Name, Bereich oder Entität
- **Ausblenden:** einzelne Werte, ganze Geräte, ganze Integrationen oder per Muster
- **Benachrichtigungen:** bei zu hoher Temperatur, schwacher Batterie oder schwachem Wifi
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
ansicht: alle        # alle, signal, batterie oder temperatur
sortierung: signal   # anfangs sortiert nach signal, batterie oder temperatur
titel: Meine Geräte  # optional, ohne Angabe keine Überschrift
offen: false         # true: Gruppen sind anfangs aufgeklappt
filter: true         # false: kein Ausblenden in der Karte
zoom: 0.7            # Größe der Karte, 0.5 bis 3
```

Ein Tippen auf einen Wert öffnet dessen Verlauf. Karten mit dem früheren Namen `custom:diagnose-ha-teilnehmer-card` funktionieren weiter.

## Was gehört zu einem Gerät?

- Alle Sensoren desselben Geräts in Home Assistant stehen in einer Zeile. Kanäle eines Shellys zählen zum Hauptgerät.
- Dasselbe Gerät aus zwei Integrationen wird zusammengefasst, wenn beide dieselbe MAC-Adresse melden.
- Hat ein Gerät mehrere Werte einer Art, steht der schlechteste da. „+2“ heißt, dass es zwei weitere gibt.
- Fehlt der sortierte Wert, steht das Gerät ganz unten, zum Beispiel unter „Ohne Batterie“.

## Ausblenden

**In der Liste:** das durchgestrichene Auge neben einem Gerät antippen. Am Computer erscheint es, wenn die Maus auf der Zeile steht. Hat das Gerät mehrere Werte, wählst du, ob nur einer davon oder das ganze Gerät verschwindet.

**Im Reiter „Ausblenden“:** Hier stehen alle gefundenen Sensoren, getrennt nach Wifi, Batterie und Temperatur.

- **Ganze Integrationen** wie Zigbee2MQTT oder Matter blendest du mit einem Tippen aus, auch künftige Geräte daraus.
- **Einzelne Sensoren** schaltest du mit dem Auge um. So zeigst du auch ein einzelnes Gerät aus einer ausgeblendeten Integration.

Beides sehen nur Administratoren.

**In den Einstellungen:** **Einstellungen > Geräte & Dienste > Wifi Geräte Manager** öffnen und das Zahnrad antippen.

| Einstellung | Wifi | Batterie | Temperatur |
| --- | --- | --- | --- |
| Entitäten ausblenden | leer | leer | `sensor.shellyhtg3_temperature` |
| Ausschluss-Muster | `*garage*`, `*norddach*` | `*batteriespannung*` | leer |
| Such-Muster | `*rssi*`, `*strength*`, `*signalstarke*`, `*signalstaerke*` | `*batterie*`, `*battery*` | `*shelly*temp*`, `sensor.kochen_pro_3em_temperature`, `sensor.ogemray25a_*_temperatur` |
| Größe der Gruppen | 10 dBm | 10 % | 5 ° |
| Blau | entfällt | entfällt | unter 25 ° |
| Gelb | ab -70 dBm | bis 30 % | ab 40 ° |
| Rot | ab -80 dBm | bis 10 % | ab 50 ° |

- Der Ausschluss geht den Such-Mustern vor. `garage` wird zu `*garage*`.
- Bei der Batterie zählen nur Sensoren, die einen Batteriestand in Prozent oder „Batterie schwach“ melden.
- Dazwischen ist alles grün. Sind die gelbe und die rote Grenze gleich, entfällt Gelb.
- Ein Wert genau auf der Grenze gehört bei der Temperatur zur höheren Gruppe: 45,0 °C steht in 45 bis 50 °C.
- „Nicht erreichbar“ sammelt Sensoren ohne Wert, „Mit anderer Einheit“ zum Beispiel ein Signal in Prozent.
- Die Einstellungen gelten für alle Karten und die Seitenleiste. Diese lässt sich über das Zahnrad abschalten.

## Benachrichtigungen

**Einstellungen > Geräte & Dienste > Wifi Geräte Manager** öffnen, das Zahnrad antippen und „Benachrichtigungen“ wählen.

| Einstellung | Vorgabe | Gemeldet wird | Muss anhalten | Erneut erst nach Erholung auf |
| --- | --- | --- | --- | --- |
| Temperatur über | 55 ° | mehr als 55 ° | 1 Minute | 52 ° |
| Batterie unter | 10 % | weniger als 10 % oder „Batterie schwach“ | 5 Minuten | 15 % |
| Wifi unter | 0 (aus) | zum Beispiel weniger als -85 dBm | 10 Minuten | -80 dBm |

- **0 schaltet die jeweilige Benachrichtigung aus.**
- „Benachrichtigung an“ legt die Ziele fest, zum Beispiel dein Handy. Ohne Auswahl erscheint die Meldung in Home Assistant.
- Mit „Beim Speichern eine Testnachricht senden“ prüfst du, ob sie ankommt.
- Jedes Gerät wird einmal gemeldet, mehrere gleichzeitig in einer Nachricht. Ein Neustart wiederholt nichts.
- Ausgeblendete Sensoren werden nicht gemeldet.

## Gestaltung

Aufbau und Aussehen lehnen sich an [Zigbee2MQTT Manager](https://github.com/Meine-smarte-Welt/zigbee2mqtt_manager) und [Matter Manager](https://github.com/Meine-smarte-Welt/matter_manager) an. Farben und Schrift kommen aus deinem Home-Assistant-Design. Alle drei Karten kennen die Einstellung `zoom`: Mit demselben Wert sind sie gleich groß. Diese Karte beginnt auf dem Dashboard mit 0,7, die Seite in der Seitenleiste zeigt volle Größe.

## Entwicklung

```bash
pip install pytest-homeassistant-custom-component
pytest
```

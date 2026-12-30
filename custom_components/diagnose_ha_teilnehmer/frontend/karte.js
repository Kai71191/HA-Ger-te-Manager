/* Karte und Seitenleiste: Wifi, Batterie und Temperatur je Gerät, in Gruppen. */
(async () => {
  const DOMAIN = "diagnose_ha_teilnehmer";
  const CARD = "wifi-geraete-manager-card";
  /* Bis 1.1.0 hieß die Karte so. Vorhandene Dashboards laufen damit weiter. */
  const OLD_CARD = "diagnose-ha-teilnehmer-card";
  const PANEL = "wifi-geraete-manager-panel";
  /* Home Assistant tauscht beim Start die Verwaltung eigener Elemente aus. Wer
     sich vorher anmeldet, geht verloren und erscheint als Konfigurationsfehler. */
  await Promise.race([
    customElements.whenDefined("home-assistant"),
    new Promise((resolve) => setTimeout(resolve, 10000)),
  ]);
  if (customElements.get(CARD)) return;

  /* Stufen von schlecht nach gut. „order“ sagt, ob hohe Gruppennummern schlechter
     sind, „worse“ dasselbe für die Werte. */
  const KINDS = {
    signal: {
      name: "Wifi", icon: "mdi:wifi", missing: "Ohne Wifi-Wert", domains: ["sensor"],
      levels: { bad: "Schwach", warn: "Mittel", good: "Gut" },
      icons: { good: "mdi:wifi-strength-4", warn: "mdi:wifi-strength-2", bad: "mdi:wifi-strength-1", none: "mdi:wifi-strength-off-outline" },
      suffix: /[\s_-]+(wi-?fi|wlan|bluetooth|ble)?[\s_-]*(signalst(ä|ae|a)rke|signal[\s_-]*strength|rssi)$/i,
      worse: -1, order: 1,
      accepts: () => true,
      fits: (value, unit) => unit === "dBm" || (!unit && value < 0),
      round: Math.round,
      band: (value, step) => Math.max(0, Math.floor(-value / step)),
      label: (n, step) => `${n ? -n * step : 0} bis ${-(n + 1) * step + 1} dBm`,
      fill: (value) => ((value + 100) / 60) * 100,
    },
    battery: {
      name: "Batterie", icon: "mdi:battery", missing: "Ohne Batterie", domains: ["sensor", "binary_sensor"],
      levels: { bad: "Fast leer", warn: "Niedrig", good: "Gut" },
      icons: { good: "mdi:battery-high", warn: "mdi:battery-low", bad: "mdi:battery-alert-variant-outline", none: "mdi:battery-unknown" },
      suffix: /[\s_-]+(batterie(stand|ladung|ladestand)?|batter(y|ie)([\s_-]*(level|low|schwach|niedrig))?|akku(stand)?)$/i,
      worse: -1, order: -1,
      // Spannung, Ladezustand als Text und Ähnliches sind keine Batteriestände
      accepts: ({ device_class: type, unit_of_measurement: unit }, id) =>
        type === "battery" || (!type && unit === "%" && id.startsWith("sensor.")),
      fits: (value, unit) => unit === "%",
      round: Math.round,
      band: (value, step) => Math.max(1, Math.ceil(value / step)),
      label: (n, step) => `${n > 1 ? (n - 1) * step + 1 : 0} bis ${Math.min(100, n * step)} %`,
      fill: (value) => value,
    },
    temperature: {
      name: "Temperatur", icon: "mdi:thermometer", missing: "Ohne Temperatur", domains: ["sensor"],
      levels: { bad: "Heiß", warn: "Warm", good: "Normal", cold: "Kalt" },
      icons: { good: "mdi:thermometer", cold: "mdi:snowflake-thermometer", warn: "mdi:thermometer-high", bad: "mdi:thermometer-alert", none: "mdi:thermometer-off" },
      suffix: /[\s_-]+(temperatur|temperature)$/i,
      worse: 1, order: 1,
      accepts: () => true,
      fits: (value, unit) => /^°/.test(unit || ""),
      round: (value) => Math.round(value * 10) / 10,
      band: (value, step) => Math.floor(value / step),
      label: (n, step, unit) => `${n * step} bis ${(n + 1) * step} ${unit}`,
      fill: (value) => (value / 80) * 100,
    },
  };
  const FILTER = "filter";
  /* Auf dem Dashboard so klein wie die beiden Karten daneben */
  const ZOOM = 0.7;
  const CHOICES = { alle: Object.keys(KINDS), signal: ["signal"], batterie: ["battery"], temperatur: ["temperature"] };
  /* Gruppen ohne Zahl: Überschrift und Platz in der Reihenfolge */
  const SPECIAL = {
    low: { rank: 1e6, label: "Meldet schwache Batterie" },
    ok: { rank: -1e6, label: "Meldet Batterie in Ordnung" },
    other: { rank: -2e6, label: "Mit anderer Einheit", icon: "mdi:help-circle-outline" },
    none: { rank: -3e6, label: "Nicht erreichbar" },
    missing: { rank: -4e6, icon: "mdi:minus-circle-outline" },
  };
  const RANKED = ["bad", "warn", "cold", "good"];
  /* Aufgeklappte Gruppen überstehen so den Wechsel zwischen Dashboards. */
  const MEMORY = new Map();

  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  const byName = (a, b) => a.name.localeCompare(b.name, "de", { numeric: true });
  const matcher = (patterns) => {
    const tests = patterns.map((pattern) => [
      pattern,
      new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i"),
    ]);
    return (id) => tests.find(([, test]) => test.test(id))?.[0];
  };

  const STYLE = `
    :host { display:block; --blue:var(--primary-color,#03a9f4); --muted:var(--secondary-text-color,#727272);
      --text:var(--primary-text-color,#212121); --line:var(--divider-color,#e0e0e0); --soft:var(--secondary-background-color,rgba(0,0,0,.04));
      --good:var(--success-color,#43a047); --warn:var(--warning-color,#ff9800); --bad:var(--error-color,#db4437); --cold:var(--info-color,#039be5); color:var(--text); }
    * { box-sizing:border-box; }
    ha-card { overflow:hidden; }
    /* Maße wie Zigbee2MQTT Manager und Matter Manager, damit die Karten nebeneinander passen */
    .content { padding:8px 16px 16px; container-type:inline-size; }
    .title { margin:4px 0 8px; color:var(--ha-card-header-color,var(--text)); font-family:var(--ha-card-header-font-family,inherit);
      font-size:var(--ha-card-header-font-size,24px); font-weight:400; line-height:1.4; }
    button { font:inherit; color:inherit; background:none; border:0; padding:0; cursor:pointer; text-align:left; -webkit-tap-highlight-color:transparent; }
    button:focus-visible, input:focus-visible { outline:2px solid var(--blue); outline-offset:1px; }
    .good { --c:var(--good); } .warn { --c:var(--warn); } .bad { --c:var(--bad); } .cold { --c:var(--cold); } .none, .other, .missing { --c:var(--muted); }

    .tabs { display:flex; gap:4px; margin-bottom:8px; border-bottom:1px solid var(--line); }
    .tab { flex:1 1 auto; min-width:0; min-height:40px; display:flex; align-items:center; justify-content:center; gap:6px; padding:8px 6px;
      border-bottom:2px solid transparent; color:var(--muted); font-size:.8em; white-space:nowrap; }
    .tab ha-icon { --mdc-icon-size:20px; flex:none; }
    .tab span { overflow:hidden; text-overflow:ellipsis; }
    .tab.on { color:var(--blue); border-color:var(--blue); font-weight:600; }
    .tab em { font-style:normal; font-size:.875em; font-weight:600; min-width:16px; padding:0 5px; border-radius:8px; text-align:center;
      background:var(--bad); color:var(--text-primary-color,#fff); }

    .chips { display:flex; flex-wrap:wrap; gap:6px; padding:2px 0 8px; }
    .chip { display:inline-flex; align-items:baseline; gap:6px; padding:3px 10px; border:1px solid var(--line); border-radius:12px;
      font-size:.8em; color:var(--muted); }
    .chip b { font-size:1.15em; font-weight:600; color:var(--c,var(--text)); font-variant-numeric:tabular-nums; }
    .chip.on { background:var(--soft); border-color:var(--c,var(--text)); }

    .tools { display:flex; align-items:center; gap:4px; padding:4px 0 10px; margin-bottom:8px; border-bottom:1px solid var(--line); }
    .tools label { flex:1 1 auto; min-width:0; display:flex; align-items:center; gap:6px; font-size:.8em; color:var(--muted); }
    .tools input { flex:1 1 auto; min-width:0; font:inherit; color:var(--text); padding:3px 8px;
      background:var(--card-background-color,#fff); border:1px solid var(--line); border-radius:6px; }
    .tools input::placeholder { color:var(--muted); opacity:1; }
    .round { flex:none; width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; border-radius:50%; color:var(--muted); --mdc-icon-size:18px; }
    .tools .round { height:28px; }

    .groups { display:grid; gap:8px; }
    .group { border:1px solid var(--line); border-radius:8px; overflow:hidden; }
    .head { width:100%; display:flex; align-items:center; gap:8px; padding:10px 12px; font-weight:600; --mdc-icon-size:20px; }
    .head > ha-icon { color:var(--c,var(--muted)); flex:none; }
    .head .label { flex:1 1 auto; min-width:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:0 8px; }
    .head small { font-size:.85em; font-weight:400; color:var(--muted); }
    .head .count { font-size:.85em; font-weight:600; min-width:24px; padding:1px 8px; border-radius:10px; text-align:center; font-variant-numeric:tabular-nums;
      background:color-mix(in srgb,var(--c,var(--muted)) 18%,transparent); }
    .head .chev { flex:none; width:8px; height:8px; margin:-4px 2px 0 4px; border:solid var(--muted); border-width:0 2px 2px 0; transform:rotate(45deg); transition:transform .15s ease; }
    .head[aria-expanded="true"] .chev { margin-top:4px; transform:rotate(225deg); }
    .rows { padding:0 12px; border-top:1px solid var(--line); }

    .row { display:flex; align-items:center; gap:4px; border-bottom:1px solid var(--line); }
    .row:last-child { border-bottom:0; }
    .main { flex:1 1 auto; min-width:0; display:flex; align-items:center; gap:12px; padding:8px 0; }
    .main > ha-icon { --mdc-icon-size:22px; color:var(--muted); flex:none; }
    .text { flex:1 1 auto; min-width:0; }
    .text b { display:block; }
    .text small { display:flex; gap:8px; }
    .text b, .text small, .text small span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .text b { font-weight:500; }
    .text small { font-size:.85em; color:var(--muted); }
    .vals { flex:none; display:flex; align-items:center; gap:8px; }
    .val { display:none; min-height:32px; align-items:center; font-size:.8em; white-space:nowrap; font-variant-numeric:tabular-nums; }
    .val.on { display:flex; flex-direction:column; align-items:flex-end; justify-content:center; gap:4px; }
    .val ha-icon, .also ha-icon { --mdc-icon-size:16px; color:var(--c,var(--muted)); flex:none; }
    .val sup { font-size:.8em; line-height:1; color:var(--muted); margin-left:3px; }
    .pill { padding:1px 9px; border-radius:10px; font-size:.85em; border:1px solid var(--c,var(--line)); color:color-mix(in srgb,var(--c,var(--muted)) 75%,var(--text)); }
    .bar { width:56px; height:8px; border-radius:4px; background:var(--line); overflow:hidden; }
    .bar i { display:block; height:100%; border-radius:4px; background:var(--c); }
    .also { display:flex; flex-wrap:wrap; gap:0 12px; margin-top:2px; font-size:.8em; color:var(--muted); font-variant-numeric:tabular-nums; }
    .also span { display:inline-flex; align-items:center; gap:4px; white-space:nowrap; }
    .ask { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:2px 0 10px; font-size:.85em; }
    .ask span { flex:1 1 100%; color:var(--muted); }
    .btn { padding:6px 12px; border:1px solid var(--line); border-radius:6px; }
    .btn.quiet { border-color:transparent; color:var(--muted); }
    .row.asking { flex-wrap:wrap; }
    .row.asking .ask { flex:1 1 100%; }
    .sources { padding:8px 0; border-bottom:1px solid var(--line); }
    .sources p { margin:0 0 6px; font-size:.82em; color:var(--muted); }
    .sources .chips { padding:0; }
    .sources .chip { align-items:center; --mdc-icon-size:14px; }
    .sources .chip.gone { background:var(--soft); }
    .sources .chip.gone span { text-decoration:line-through; }
    .off .main { opacity:.55; }
    .round.hide { margin-right:-8px; }
    .empty { margin:0; padding:20px 0; text-align:center; line-height:1.5; color:var(--muted); }
    .more { display:flex; align-items:center; gap:8px; width:100%; margin-top:8px; padding:10px 12px; border:1px solid var(--line); border-radius:8px; --mdc-icon-size:20px; }
    .more ha-icon { color:var(--muted); }

    .toast { position:sticky; bottom:12px; z-index:2; display:flex; align-items:center; gap:12px; margin-top:12px; padding:10px 14px; border-radius:8px;
      background:var(--text); color:var(--card-background-color,#fff); font-size:.9em; }
    .toast span { flex:1 1 auto; min-width:0; overflow-wrap:anywhere; }
    .toast button { font-weight:600; min-height:32px; padding:0 6px; text-decoration:underline; text-underline-offset:3px; }
    [hidden] { display:none !important; }

    @media (hover:hover) and (pointer:fine) {
      .head:hover, .more:hover, .round:hover, .chip:hover, .btn:hover { background:var(--soft); }
      .main:hover b, .val:hover { text-decoration:underline; text-underline-offset:3px; }
      .list .round.hide { opacity:0; }
      .list .row:hover .round.hide, .list .row:focus-within .round.hide { opacity:1; }
    }
    /* Mit dem Finger braucht es etwas mehr Fläche */
    @media (pointer:coarse) {
      .tab { min-height:44px; }
      .chip { padding:6px 12px; border-radius:16px; }
      .round, .tools .round { width:40px; height:40px; }
    }
    /* Breit genug: jeder Wert hat seine eigene Spalte */
    @container (min-width:620px) {
      .many .vals { display:grid; grid-template-columns:repeat(3,88px); }
      .many .val { display:flex; justify-content:flex-end; gap:5px; }
      .many .val.on { flex-direction:column; align-items:flex-end; justify-content:center; }
      .many .also { display:none; }
    }
    @container (max-width:430px) {
      .tabs.crowded .tab { flex:0 1 auto; padding:8px 10px; }
      .tabs.crowded .tab.on { flex:1 1 auto; }
      .tabs.crowded .tab:not(.on) span { display:none; }
    }
    @media (prefers-reduced-motion:reduce) { .head .chev { transition:none; } }
  `;

  class ManagerCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${STYLE}</style><ha-card><div class="content"><h1 class="title" hidden></h1>
        <div class="tabs" role="tablist"></div><div class="chips"></div>
        <div class="tools"><label>Suche<input type="search" placeholder="Name, Bereich oder Entität"></label>
          <button class="round" data-all="1" title="Alle aufklappen" aria-label="Alle aufklappen"><ha-icon icon="mdi:unfold-more-horizontal"></ha-icon></button>
          <button class="round" data-all="0" title="Alle zuklappen" aria-label="Alle zuklappen"><ha-icon icon="mdi:unfold-less-horizontal"></ha-icon></button></div>
        <div class="body"></div><div class="toast" role="status" hidden></div></div></ha-card>`;
      const $ = (selector) => this.shadowRoot.querySelector(selector);
      this._el = { content: $(".content"), title: $(".title"), tabs: $(".tabs"), chips: $(".chips"), tools: $(".tools"), input: $("input"), body: $(".body"), toast: $(".toast") };
      this._html = {};
      this._tracked = [];
      this._query = "";
      this._chip = "";
      this._found = new Map();
      this.shadowRoot.addEventListener("click", (ev) => this._click(ev));
      this._el.input.addEventListener("input", () => {
        this._query = this._el.input.value.trim().toLowerCase();
        this._found.clear();
        this._render();
      });
      // Sonst öffnet Tippen im Suchfeld die Tastenkürzel von Home Assistant
      this._el.input.addEventListener("keydown", (ev) => {
        if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) ev.stopPropagation();
      });
      // Während eines Klicks nichts austauschen, sonst geht er verloren
      this.shadowRoot.addEventListener("pointerdown", () => (this._pressed = true));
      this._release = () => setTimeout(() => {
        this._pressed = false;
        if (this._late) this._render();
      });
    }

    /* ---- Schnittstelle zu Home Assistant ---- */
    static getStubConfig() { return { ansicht: "alle" }; }
    static getConfigForm() {
      const labels = { ansicht: "Anzeigen", sortierung: "Anfangs sortiert nach", titel: "Überschrift (leer: keine)", offen: "Gruppen anfangs aufgeklappt", filter: "Ausblenden in der Karte erlauben (nur Administratoren)", zoom: "Zoomfaktor der Karte" };
      const select = (options) => ({ select: { mode: "dropdown", options: Object.entries(options).map(([value, label]) => ({ value, label })) } });
      return {
        schema: [
          { name: "ansicht", default: "alle", selector: select({ alle: "Wifi, Batterie und Temperatur", signal: "Nur Wifi", batterie: "Nur Batterie", temperatur: "Nur Temperatur" }) },
          { name: "sortierung", default: "signal", selector: select({ signal: "Wifi", batterie: "Batterie", temperatur: "Temperatur" }) },
          { name: "titel", selector: { text: {} } },
          { name: "offen", default: false, selector: { boolean: {} } },
          { name: "filter", default: true, selector: { boolean: {} } },
          { name: "zoom", default: ZOOM, selector: { number: { min: 0.5, max: 3, step: 0.1, mode: "slider" } } },
        ],
        computeLabel: (field) => labels[field.name],
      };
    }
    getCardSize() { return 6; }
    getGridOptions() { return { columns: 12, min_columns: 6 }; }
    setConfig(config) {
      const { ansicht = "alle", sortierung, zoom = ZOOM } = config;
      if (!CHOICES[ansicht]) throw new Error(`Unbekannte Ansicht „${ansicht}“. Möglich: ${Object.keys(CHOICES).join(", ")}`);
      if (sortierung && (sortierung === "alle" || !CHOICES[sortierung])) throw new Error(`Unbekannte Sortierung „${sortierung}“. Möglich: signal, batterie, temperatur`);
      const [wish] = CHOICES[sortierung || "signal"];
      if (sortierung !== this._config?.sortierung) this._view = wish;
      this._config = config;
      this._kinds = CHOICES[ansicht];
      if (!this._kinds.includes(this._view)) this._view = this._kinds.includes(wish) ? wish : this._kinds[0];
      const title = config.titel || "";
      this._el.title.textContent = title;
      this._el.title.hidden = !title;
      const size = Number(zoom);
      this._el.content.style.zoom = size >= 0.5 && size <= 3 ? size : ZOOM;
      this._collect();
      this._render();
    }
    set hass(hass) {
      const old = this._hass;
      this._hass = hass;
      if (old?.connection !== hass.connection) this._subscribe();
      if (!this._settings) return;
      const count = Object.keys(hass.states).length;
      if (count !== this._count || old?.entities !== hass.entities || old?.devices !== hass.devices || old?.areas !== hass.areas) {
        this._count = count;
        this._collect();
      } else if (!this._tracked.some((id) => old.states[id] !== hass.states[id])) return;
      this._schedule();
    }
    connectedCallback() {
      for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, this._release);
      this._subscribe();
    }
    disconnectedCallback() {
      for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, this._release);
      this._pressed = false;
      clearTimeout(this._timer);
      this._timer = null;
      this._unsubscribe();
    }

    async _subscribe() {
      if (!this._hass || !this.isConnected) return;
      this._unsubscribe();
      const token = (this._token = {});
      try {
        const unsub = await this._hass.connection.subscribeMessage((settings) => {
          if (token !== this._token) return;
          this._settings = settings;
          this._error = null;
          this._collect();
          this._render();
        }, { type: `${DOMAIN}/subscribe` });
        if (token === this._token) this._unsub = unsub;
        else unsub();
      } catch {
        if (token !== this._token) return;
        this._error = "Die Integration „Wifi Geräte Manager“ antwortet nicht.";
        this._render();
        this._retry = setTimeout(() => this._subscribe(), 5000);
      }
    }
    _unsubscribe() {
      clearTimeout(this._retry);
      this._token = null;
      this._unsub?.()?.catch?.(() => {});
      this._unsub = null;
    }

    /* ---- Daten ---- */
    /* Welche Sensoren gibt es, was ist ausgeblendet, und was gehört zu einem Gerät? */
    _collect() {
      if (!this._hass || !this._settings) return;
      const { states, entities = {}, devices = {}, areas = {} } = this._hass;
      const ids = Object.keys(states);
      // Kanäle zählen zum Hauptgerät, dieselbe Adresse in zwei Integrationen ist ein Gerät
      const keys = new Map();
      const links = new Map();
      const keyOf = (device) => {
        if (!keys.has(device.id)) {
          const own = (device.connections || []).map((link) => link.join(" ").toLowerCase());
          const key = own.map((link) => links.get(link)).find(Boolean) || device.id;
          for (const link of own) links.set(link, key);
          keys.set(device.id, key);
        }
        return keys.get(device.id);
      };
      this._sensors = {};
      const found = new Map();
      for (const kind of this._kinds) {
        const { domains, accepts, suffix } = KINDS[kind];
        const { include, exclude, exclude_patterns, exclude_sources, keep } = this._settings[kind];
        const wanted = matcher(include);
        const unwanted = matcher(exclude_patterns);
        const sensors = ids
          .filter((id) => domains.includes(id.split(".", 1)[0]) && wanted(id) && accepts(states[id].attributes, id))
          .map((id) => {
            const entity = entities[id];
            const own = devices[entity?.device_id];
            const device = devices[own?.parent_device_id] || own;
            const full = states[id].attributes.friendly_name || id;
            const short = full.replace(suffix, "").trim();
            const source = device?.identifiers?.some(([, value]) => String(value).startsWith("zigbee2mqtt_")) ? "zigbee2mqtt" : entity?.platform || "";
            const radios = (device?.connections || []).map(([type]) => type);
            const pattern = unwanted(id);
            const rule = Boolean(pattern) || exclude_sources.includes(source);
            const mode = exclude.includes(id) ? "hide" : keep.includes(id) ? "show" : "rule";
            return {
              id, kind, full, source, pattern, rule, mode, off: mode === "hide" || (mode === "rule" && rule),
              name: short || full, key: device ? keyOf(device) : id,
              // Kanalnamen passen nicht als Name für das ganze Gerät
              title: short && short !== full && own === device ? short : "",
              device: device?.name_by_user || device?.name,
              info: [areas[device?.area_id || own?.area_id || entity?.area_id]?.name, device?.model].filter(Boolean),
              radio: radios.includes("mac") ? "" : source === "zigbee2mqtt" ? "zigbee" : radios.find((type) => type === "bluetooth" || type === "zigbee"),
            };
          });
        this._rename(sensors, (sensor) => sensor.full);
        this._sensors[kind] = sensors.sort(byName);
        for (const sensor of sensors) {
          if (sensor.off) continue;
          if (!found.has(sensor.key)) found.set(sensor.key, { key: sensor.key, sensors: {} });
          (found.get(sensor.key).sensors[kind] ??= []).push(sensor);
        }
      }
      this._devices = [...found.values()].map((device) => {
        const lists = Object.values(device.sensors);
        const all = lists.flat();
        const [first] = all;
        return {
          ...device, source: first.source, info: all.find((sensor) => sensor.info.length)?.info || [], radio: first.radio,
          name: lists.find((list) => list.length === 1 && list[0].title)?.[0].title || first.device || first.name,
        };
      }).sort(byName);
      this._tracked = this._devices.flatMap((device) => Object.values(device.sensors).flat().map((sensor) => sensor.id));
    }
    /* Gleiche Kurznamen sagen nichts, dann lieber der ganze Name */
    _rename(items, better) {
      const names = new Map();
      for (const { name } of items) names.set(name, (names.get(name) || 0) + 1);
      for (const item of items) if (names.get(item.name) > 1) item.name = better(item);
    }
    /* Wert, Stufe und Gruppe. „score“ findet den schlechtesten Wert eines Geräts. */
    _measure({ id, kind }) {
      const { fits, round, worse, band, label, order, icons } = KINDS[kind];
      const { step, cold, warn, bad } = this._settings[kind];
      const state = this._hass.states[id];
      const make = (level, group, text, score, more) => ({ id, level, group, text, score, icon: icons[level] || SPECIAL[level].icon, rank: SPECIAL[group]?.rank, ...more });
      if (!state || ["unavailable", "unknown"].includes(state.state)) return make("none", "none", "–", -3e9);
      if (id.startsWith("binary_sensor.")) return state.state === "on" ? make("bad", "low", "Schwach", 1e9) : make("good", "ok", "OK", -1e9);
      const unit = state.attributes.unit_of_measurement;
      const raw = state.state.trim() === "" ? NaN : Number(state.state);
      const text = this._hass.formatEntityState?.(state) ?? `${state.state} ${unit || ""}`;
      if (!Number.isFinite(raw) || !fits(raw, unit)) return make("other", "other", text, -2e9);
      const value = round(raw);
      const past = (limit) => (value - limit) * worse >= 0;
      const group = band(value, step);
      return make(past(bad) ? "bad" : past(warn) ? "warn" : value < cold ? "cold" : "good", group, text, value * worse, { value, label: label(group, step, unit), rank: group * order });
    }
    /* Je Gerät und Art der schlechteste Wert */
    _values() {
      return this._devices.map((device) => {
        const values = {};
        for (const [kind, sensors] of Object.entries(device.sensors)) {
          const measured = sensors.map((sensor) => this._measure(sensor)).sort((a, b) => b.score - a.score);
          const more = measured.filter((item) => item.value !== undefined).length - 1;
          values[kind] = { ...measured[0], more: measured[0].value === undefined ? 0 : more };
        }
        return { ...device, values };
      });
    }
    get _admin() { return this._hass?.user?.is_admin && this._config.filter !== false; }
    _matches(...texts) {
      return !this._query || texts.flat().some((text) => text?.toLowerCase().includes(this._query));
    }
    _sourceName(source) {
      return source === "zigbee2mqtt" ? "Zigbee2MQTT" : this._localize?.(`component.${source}.title`) || source;
    }
    /* Die Namen der Integrationen lädt Home Assistant erst auf Anfrage */
    async _loadNames() {
      const sources = [...new Set(Object.values(this._sensors).flat().map((sensor) => sensor.source))].filter((source) => source && source !== "zigbee2mqtt").sort();
      if (this._named === sources.join()) return;
      this._named = sources.join();
      try {
        this._localize = (await this._hass.loadBackendTranslation?.("title", sources)) || this._hass.localize;
        this._render();
      } catch { /* dann bleibt es beim technischen Namen */ }
    }

    /* ---- Anzeige ---- */
    _schedule() {
      // Beim Start ändern sich viele Zustände auf einmal
      this._timer ??= setTimeout(() => {
        this._timer = null;
        this._render();
      }, 500);
    }
    _put(name, html) {
      if (this._html[name] === html) return;
      this._html[name] = html;
      const focus = this.shadowRoot.activeElement?.dataset?.key;
      this._el[name].innerHTML = html;
      if (focus) this._el[name].querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    }
    _render() {
      if (!this._config) return;
      if (this._pressed) {
        this._late = true;
        return;
      }
      this._late = false;
      const ready = this._hass && this._settings && !this._error;
      for (const part of ["tabs", "chips", "tools"]) this._el[part].hidden = !ready;
      if (!ready) return this._put("body", `<p class="empty">${this._error || "Wird geladen …"}</p>`);
      const devices = this._values();
      if (this._view === FILTER && !this._admin) this._view = this._kinds[0];
      const tabs = [...this._kinds, ...(this._admin ? [FILTER] : [])];
      this._el.tabs.hidden = tabs.length < 2;
      this._el.tabs.classList.toggle("crowded", tabs.length > 2);
      this._put("tabs", tabs.map((view) => {
        const kind = KINDS[view];
        const name = kind?.name || "Ausblenden";
        const bad = kind ? devices.filter((device) => device.values[view]?.level === "bad").length : 0;
        const on = view === this._view;
        return `<button class="tab ${on ? "on" : ""}" role="tab" aria-selected="${on}" aria-label="${name}" title="${kind ? `Nach ${name} sortieren` : name}" data-key="tab-${view}" data-tab="${view}">
          <ha-icon icon="${kind?.icon || "mdi:eye-off-outline"}"></ha-icon><span>${name}</span>${bad ? `<em title="${kind.levels.bad}">${bad}</em>` : ""}</button>`;
      }).join(""));
      if (this._view === FILTER) this._renderFilter();
      else this._renderList(devices);
    }
    _chips(list) {
      this._put("chips", list.map(([key, count, text, level]) =>
        `<button class="chip ${count && level ? level : ""} ${key === this._chip ? "on" : ""}" aria-pressed="${key === this._chip}" data-key="chip-${key}" data-chip="${key}"><b>${count}</b>${text}</button>`
      ).join(""));
    }
    _isOpen(key) {
      // Gesuchtes gleich zeigen, ohne die gemerkten Gruppen zu ändern
      if (this._query || this._chip) return this._found.get(key) ?? true;
      return MEMORY.get(key) ?? Boolean(this._config.offen && !key.endsWith(":missing"));
    }
    _toggle(key, open) { (this._query || this._chip ? this._found : MEMORY).set(key, open); }
    _group({ key, icon, level, label, note, count }, rows) {
      const open = this._isOpen(key);
      return `<section class="group"><button class="head ${level}" aria-expanded="${open}" data-key="${esc(key)}" data-group="${esc(key)}">
        <ha-icon icon="${icon}"></ha-icon><span class="label">${label}${note ? `<small>${note}</small>` : ""}</span><span class="count">${count}</span><span class="chev"></span></button>
        ${open ? `<div class="rows">${rows()}</div>` : ""}</section>`;
    }

    _renderList(devices) {
      const view = this._view;
      const { levels, icons, missing } = KINDS[view];
      const { warn, bad } = this._settings[view];
      const count = (level) => devices.filter((device) => device.values[view]?.level === level).length;
      this._chips([
        ["", devices.length, "Geräte"],
        ...["bad", "warn", "good", "cold"].filter((level) => levels[level] && !(level === "warn" && warn === bad)).map((level) => [level, count(level), levels[level], level]),
        ["none", count("none"), SPECIAL.none.label, "bad"],
      ]);
      const groups = new Map();
      for (const device of devices) {
        const value = device.values[view];
        if (this._chip && value?.level !== this._chip) continue;
        if (!this._matches(device.name, device.info, Object.values(device.sensors).flat().map((sensor) => sensor.id))) continue;
        const group = value ? value.group : "missing";
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(device);
      }
      const rank = ([group, [device]]) => device.values[view]?.rank ?? SPECIAL[group].rank;
      const html = [...groups].sort((a, b) => rank(b) - rank(a)).map(([group, list]) => {
        const found = RANKED.filter((level) => list.some((device) => device.values[view]?.level === level));
        const level = found[0] || group;
        const label = group === "missing" ? missing : SPECIAL[group]?.label || list[0].values[view].label;
        return this._group(
          { key: `${view}:${group}`, icon: icons[level] || SPECIAL[group].icon, level, label, count: list.length,
            note: SPECIAL[group] ? "" : found.map((name) => levels[name]).join(", ") },
          () => list.sort((a, b) => (b.values[view]?.score ?? 0) - (a.values[view]?.score ?? 0)).map((device) => this._row(device, view)).join("")
        );
      });
      const nothing = this._query || this._chip ? "Nichts gefunden." : "Kein Sensor passt zu den eingestellten Mustern.";
      this._put("body", html.length ? `<div class="groups list ${this._kinds.length > 1 ? "many" : ""}">${html.join("")}</div>` : `<p class="empty">${nothing}</p>`);
    }
    _row(device, view) {
      const { name, info, values, key, radio } = device;
      const active = values[view];
      const lead = active || Object.values(values)[0];
      const kinds = this._kinds.filter((kind) => values[kind]);
      const text = (value) => `${esc(value.text)}${value.more ? `<sup>+${value.more}</sup>` : ""}`;
      const hint = (kind) => `${KINDS[kind].name}: ${esc(values[kind].text)}${values[kind].more ? `, schlechtester von ${values[kind].more + 1} Werten` : ""}`;
      const cells = this._kinds.map((kind) => {
        const value = values[kind];
        if (!value) return `<span class="val"></span>`;
        const attributes = `data-key="${value.id}-${kind}" data-info="${value.id}" title="${hint(kind)}" aria-label="${esc(name)}, ${hint(kind)}"`;
        if (kind !== view) return `<button class="val ${value.level}" ${attributes}><ha-icon icon="${value.icon}"></ha-icon><span>${text(value)}</span></button>`;
        const width = value.value === undefined ? null : Math.min(100, Math.max(4, KINDS[kind].fill(value.value))).toFixed(0);
        return `<button class="val on ${value.level}" ${attributes}><span class="pill">${text(value)}</span>${width === null ? "" : `<span class="bar"><i style="width:${width}%"></i></span>`}</button>`;
      });
      const also = kinds.filter((kind) => kind !== view).map((kind) => `<span class="${values[kind].level}"><ha-icon icon="${values[kind].icon}"></ha-icon>${text(values[kind])}</span>`);
      const asking = this._ask === key;
      return `<div class="row ${asking ? "asking" : ""}"><button class="main" data-key="${esc(key)}" data-info="${lead.id}">
        <ha-icon icon="${view === "signal" && radio && active ? `mdi:${radio}` : lead.icon}"></ha-icon><span class="text"><b>${esc(name)}</b><small>${(info.length ? info : [lead.id]).map((part) => `<span>${esc(part)}</span>`).join("")}</small>${also.length ? `<span class="also">${also.join("")}</span>` : ""}</span></button>
        <div class="vals">${cells.join("")}</div>
        ${this._admin ? `<button class="round hide" data-key="hide-${esc(key)}" data-hide="${esc(key)}" title="Ausblenden" aria-label="${esc(name)} ausblenden"><ha-icon icon="mdi:eye-off-outline"></ha-icon></button>` : ""}
        ${asking ? `<div class="ask"><span>Was soll ausgeblendet werden?</span>${kinds.map((kind) => `<button class="btn" data-drop="${kind}">Nur ${KINDS[kind].name}</button>`).join("")}<button class="btn" data-drop="all">Ganzes Gerät</button><button class="btn quiet" data-drop="">Abbrechen</button></div>` : ""}</div>`;
    }

    _renderFilter() {
      this._loadNames();
      const all = Object.values(this._sensors).flat();
      this._chips([["", all.length, "Sensoren gefunden"], ["hidden", all.filter((sensor) => sensor.off).length, "Ausgeblendet"]]);
      const html = this._kinds.map((kind) => {
        const list = this._sensors[kind].filter((sensor) => (!this._chip || sensor.off) && this._matches(sensor.name, sensor.info, sensor.id, this._sourceName(sensor.source)));
        if (!list.length) return "";
        const off = this._sensors[kind].filter((sensor) => sensor.off).length;
        return this._group(
          { key: `filter:${kind}`, icon: KINDS[kind].icon, level: "", label: KINDS[kind].name, note: `${off} ausgeblendet`, count: list.length },
          () => this._sources(kind) + list.map((sensor) => this._filterRow(sensor)).join("")
        );
      }).join("");
      this._put("body", `${html ? `<div class="groups">${html}</div>` : `<p class="empty">${this._query || !this._chip ? "Nichts gefunden." : "Nichts ausgeblendet."}</p>`}
        <button class="more" data-key="more" data-settings><ha-icon icon="mdi:cog"></ha-icon>Muster, Grenzwerte und Benachrichtigungen einstellen</button>`);
    }
    _sources(kind) {
      const counts = new Map();
      for (const { source } of this._sensors[kind]) if (source) counts.set(source, (counts.get(source) || 0) + 1);
      if (!counts.size) return "";
      const gone = this._settings[kind].exclude_sources;
      return `<div class="sources"><p>Ganze Integration aus- oder einblenden</p><div class="chips">${[...counts].sort((a, b) => b[1] - a[1]).map(([source, count]) => {
        const off = gone.includes(source);
        const name = esc(this._sourceName(source));
        return `<button class="chip ${off ? "gone" : ""}" aria-pressed="${off}" title="${name} ${off ? "einblenden" : "ausblenden"}" data-key="source-${kind}-${esc(source)}" data-source="${esc(source)}" data-kind="${kind}" ${off ? "data-show" : ""}>
          <ha-icon icon="${off ? "mdi:eye-off" : "mdi:eye-outline"}"></ha-icon><span>${name}</span><b>${count}</b></button>`;
      }).join("")}</div></div>`;
    }
    _filterRow({ id, kind, name, off, mode, pattern, source }) {
      const action = off ? "einblenden" : "ausblenden";
      const why = mode === "hide" ? "Einzeln ausgeblendet" : pattern ? `Ausgeblendet durch Muster ${pattern}` : `Ausgeblendet mit ${this._sourceName(source)}`;
      return `<div class="row ${off ? "off" : ""}"><button class="main" data-key="${id}-${kind}" data-info="${id}"><span class="text"><b>${esc(name)}</b><small>${esc(off ? why : id)}</small></span></button>
        <button class="round hide" data-key="eye-${id}-${kind}" data-eye="${id}" data-kind="${kind}" title="${action}" aria-label="${esc(name)} ${action}"><ha-icon icon="${off ? "mdi:eye-off" : "mdi:eye-outline"}"></ha-icon></button></div>`;
    }

    /* ---- Bedienung ---- */
    _click(ev) {
      const target = ev.target.closest("button");
      if (!target) return;
      const { tab, chip, group, all, info, hide, drop, eye, source, kind, settings, undo } = target.dataset;
      this._pressed = false;
      if (info) return this._fire("hass-more-info", { entityId: info });
      if (settings !== undefined) {
        history.pushState(null, "", `/config/integrations/integration/${DOMAIN}`);
        return this._fire("location-changed", { replace: false });
      }
      if (undo !== undefined) return this._save({ type: `${DOMAIN}/modes`, changes: this._undo });
      if (eye) {
        const sensor = this._sensors[kind].find((item) => item.id === eye);
        return this._setModes([sensor], !sensor.off, sensor.name);
      }
      if (source) return this._save({ type: `${DOMAIN}/source`, category: kind, source, hidden: target.dataset.show === undefined });
      const asked = this._ask;
      this._ask = null;
      if (tab) {
        this._view = tab;
        this._chip = this._query = this._el.input.value = "";
        this._found.clear();
      } else if (chip !== undefined) {
        this._chip = this._chip === chip ? "" : chip;
        this._found.clear();
      } else if (group) this._toggle(group, !this._isOpen(group));
      else if (all) this._el.body.querySelectorAll("[data-group]").forEach((el) => this._toggle(el.dataset.group, all === "1"));
      else if (hide || drop) {
        const device = this._devices.find((item) => item.key === (hide || asked));
        const kinds = Object.keys(device?.sensors || {});
        // Hat das Gerät mehrere Werte, erst fragen
        if (hide && kinds.length > 1) this._ask = asked === hide ? null : hide;
        else if (device) {
          const only = drop && drop !== "all" ? drop : null;
          this._setModes(only ? device.sensors[only] : Object.values(device.sensors).flat(), true, only ? `${device.name}: ${KINDS[only].name}` : device.name);
        }
      }
      this._render();
    }
    _fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail })); }
    /* Passt schon eine Regel, genügt es, die Ausnahme zu setzen oder zu löschen */
    _setModes(sensors, hidden, name) {
      this._undo = sensors.map(({ kind, id, mode }) => ({ category: kind, entity_id: id, mode }));
      const changes = sensors.map(({ kind, id, rule }) => ({ category: kind, entity_id: id, mode: hidden ? (rule ? "rule" : "hide") : rule ? "show" : "rule" }));
      return this._save({ type: `${DOMAIN}/modes`, changes }, hidden ? `<span>${esc(name)} ausgeblendet</span><button data-undo>Rückgängig</button>` : "");
    }
    async _save(message, toast = "") {
      try {
        await this._hass.callWS(message);
        this._toast(toast);
      } catch {
        this._toast("<span>Das konnte nicht gespeichert werden. Lade die Seite neu und versuche es noch einmal.</span>");
      }
    }
    _toast(html) {
      clearTimeout(this._toasting);
      this._el.toast.innerHTML = html;
      this._el.toast.hidden = !html;
      if (html) this._toasting = setTimeout(() => (this._el.toast.hidden = true), 7000);
    }
  }

  /* Die Karte als eigene Seite, erreichbar über die Seitenleiste. */
  class ManagerPanel extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).innerHTML = `<style>
        :host { display:block; min-height:100%; background:var(--primary-background-color,#fafafa); }
        header { position:sticky; top:0; z-index:3; display:flex; align-items:center; gap:8px; height:var(--header-height,56px); padding:0 12px; font-size:20px;
          background:var(--app-header-background-color,var(--primary-color,#03a9f4)); color:var(--app-header-text-color,var(--text-primary-color,#fff));
          border-bottom:var(--app-header-border-bottom,none); }
        main { max-width:900px; margin:0 auto; padding:16px; }
        @media (max-width:600px) { main { padding:8px; } }
      </style><header><ha-menu-button></ha-menu-button><span>Wifi Geräte Manager</span></header><main></main>`;
      this._menu = this.shadowRoot.querySelector("ha-menu-button");
      this._card = document.createElement(CARD);
      this._card.setConfig({ zoom: 1 });
      this.shadowRoot.querySelector("main").append(this._card);
    }
    connectedCallback() {
      // Vor der Anmeldung des Elements gesetzte Werte übernehmen
      for (const name of ["hass", "narrow"]) {
        if (!Object.hasOwn(this, name)) continue;
        const value = this[name];
        delete this[name];
        this[name] = value;
      }
    }
    set hass(hass) { this._menu.hass = this._card.hass = hass; }
    set narrow(narrow) { this._menu.narrow = narrow; }
  }

  customElements.define(CARD, ManagerCard);
  customElements.define(OLD_CARD, class extends ManagerCard {});
  customElements.define(PANEL, ManagerPanel);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: CARD,
    name: "Wifi Geräte Manager",
    description: "Wifi, Batterie und Temperatur aller Geräte in aufklappbaren Gruppen",
    preview: true,
  });
})();

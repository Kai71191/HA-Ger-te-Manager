/* Karte und Seitenleiste: Signalstärke und Temperatur in Gruppen. */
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

  const VIEWS = {
    signal: {
      name: "Signalstärke", title: "Signalstärken", icon: "mdi:wifi",
      levels: { good: "Gut", warn: "Mittel", bad: "Schwach", none: "Nicht erreichbar", other: "Ohne dBm-Wert" },
      icons: { good: "mdi:wifi-strength-4", warn: "mdi:wifi-strength-2", bad: "mdi:wifi-strength-1", none: "mdi:wifi-strength-off-outline", other: "mdi:help-circle-outline" },
      suffix: /[\s_-]+(wi-?fi|wlan|bluetooth|ble)?[\s_-]*(signalst(ä|ae|a)rke|signal[\s_-]*strength|rssi)$/i,
      worse: -1,
      fits: (value, unit) => unit === "dBm" || (!unit && value < 0),
      round: Math.round,
      band: (value, step) => Math.max(0, Math.floor(-value / step)),
      label: (n, step) => `${n ? -n * step : 0} bis ${-(n + 1) * step + 1} dBm`,
      fill: (value) => ((value + 100) / 60) * 100,
    },
    temperature: {
      name: "Temperatur", title: "Temperaturen", icon: "mdi:thermometer",
      levels: { good: "Normal", cold: "Kalt", warn: "Warm", bad: "Heiß", none: "Nicht erreichbar", other: "Ohne Temperaturwert" },
      icons: { good: "mdi:thermometer", cold: "mdi:snowflake-thermometer", warn: "mdi:thermometer-high", bad: "mdi:thermometer-alert", none: "mdi:thermometer-off", other: "mdi:help-circle-outline" },
      suffix: /[\s_-]+(temperatur|temperature)$/i,
      worse: 1,
      fits: (value, unit) => /^°/.test(unit || ""),
      round: (value) => Math.round(value * 10) / 10,
      band: (value, step) => Math.floor(value / step),
      label: (n, step, unit) => `${n * step} bis ${(n + 1) * step} ${unit}`,
      fill: (value) => (value / 80) * 100,
    },
  };
  const FILTER = "filter";
  const CHOICES = { alle: ["signal", "temperature"], signal: ["signal"], temperatur: ["temperature"] };
  /* Aufgeklappte Gruppen überstehen so den Wechsel zwischen Dashboards. */
  const MEMORY = new Map();

  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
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
    .content { padding:8px 16px 16px; container-type:inline-size; }
    .titled .content { padding-top:0; margin-top:-12px; }
    button { font:inherit; color:inherit; background:none; border:0; padding:0; cursor:pointer; text-align:left; -webkit-tap-highlight-color:transparent; }
    button:focus-visible, input:focus-visible { outline:2px solid var(--blue); outline-offset:1px; }
    .good { --c:var(--good); } .warn { --c:var(--warn); } .bad { --c:var(--bad); } .cold { --c:var(--cold); } .none, .other { --c:var(--muted); }

    .tabs { display:flex; gap:4px; margin-bottom:10px; border-bottom:1px solid var(--line); }
    .tab { flex:1 1 auto; min-width:0; min-height:44px; display:flex; align-items:center; justify-content:center; gap:6px; padding:8px 6px;
      border-bottom:2px solid transparent; margin-bottom:-1px; color:var(--muted); font-size:.85em; white-space:nowrap; }
    .tab ha-icon { --mdc-icon-size:22px; flex:none; }
    .tab span { overflow:hidden; text-overflow:ellipsis; }
    .tab.on { color:var(--blue); border-color:var(--blue); font-weight:600; }
    .tab em { font-style:normal; font-size:.85em; line-height:1.5; font-weight:600; min-width:18px; padding:0 6px; border-radius:9px; text-align:center;
      background:var(--bad); color:var(--text-primary-color,#fff); }

    .chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px; }
    .chip { display:inline-flex; align-items:baseline; gap:6px; min-height:32px; padding:5px 12px; border:1px solid var(--line); border-radius:16px;
      font-size:.82em; line-height:1.45; color:var(--muted); }
    .chip b { font-size:1.15em; font-weight:600; color:var(--c,var(--text)); font-variant-numeric:tabular-nums; }
    .chip.on { background:var(--soft); border-color:var(--c,var(--text)); }

    .tools { display:flex; align-items:center; gap:4px; padding-bottom:10px; margin-bottom:10px; border-bottom:1px solid var(--line); }
    .tools > ha-icon { --mdc-icon-size:20px; color:var(--muted); margin-right:4px; flex:none; }
    .tools input { flex:1 1 auto; min-width:0; min-height:36px; font:inherit; font-size:.9em; color:var(--text); padding:6px 10px;
      background:var(--card-background-color,#fff); border:1px solid var(--line); border-radius:6px; }
    .tools input::placeholder { color:var(--muted); opacity:1; }
    .round { flex:none; width:40px; height:40px; display:inline-flex; align-items:center; justify-content:center; border-radius:50%; color:var(--muted); --mdc-icon-size:20px; }

    .groups { display:grid; gap:8px; }
    .group { border:1px solid var(--line); border-radius:8px; overflow:hidden; }
    .head { width:100%; min-height:44px; display:flex; align-items:center; gap:10px; padding:10px 12px; font-weight:600; --mdc-icon-size:22px; }
    .head > ha-icon { color:var(--c,var(--muted)); flex:none; }
    .head .label { flex:1 1 auto; min-width:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:0 8px; }
    .head small { font-size:.82em; font-weight:400; color:var(--muted); }
    .head .count { font-size:.9em; font-weight:600; min-width:28px; padding:1px 9px; border-radius:12px; text-align:center; font-variant-numeric:tabular-nums;
      background:color-mix(in srgb,var(--c,var(--muted)) 18%,transparent); }
    .head .chev { --mdc-icon-size:22px; color:var(--muted); transition:transform .15s ease; }
    .head[aria-expanded="true"] .chev { transform:rotate(180deg); }
    .rows { padding:0 12px; border-top:1px solid var(--line); }

    .row { display:flex; align-items:center; gap:4px; border-bottom:1px solid var(--line); }
    .row:last-child { border-bottom:0; }
    .main { flex:1 1 auto; min-width:0; min-height:48px; display:flex; align-items:center; gap:12px; padding:8px 0; }
    .main > ha-icon { --mdc-icon-size:22px; color:var(--muted); flex:none; }
    .text { flex:1 1 auto; min-width:0; }
    .text b, .text small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .text b { font-weight:500; }
    .text small { font-size:.85em; color:var(--muted); }
    .value { flex:none; display:flex; flex-direction:column; align-items:flex-end; gap:5px; }
    .pill { font-size:.82em; line-height:1.5; padding:0 9px; border-radius:11px; border:1px solid var(--c,var(--line)); white-space:nowrap; font-variant-numeric:tabular-nums; }
    .bar { width:64px; height:6px; border-radius:3px; background:var(--line); overflow:hidden; }
    .bar i { display:block; height:100%; border-radius:3px; background:var(--c); }
    .off .main { opacity:.55; }
    .round.hide { margin-right:-8px; }
    .empty { margin:0; padding:20px 0; text-align:center; line-height:1.5; color:var(--muted); }
    .more { display:flex; align-items:center; gap:8px; width:100%; min-height:44px; margin-top:8px; padding:10px 12px; border:1px solid var(--line); border-radius:8px; --mdc-icon-size:20px; }
    .more ha-icon { color:var(--muted); }

    .toast { position:sticky; bottom:12px; z-index:2; display:flex; align-items:center; gap:12px; margin-top:12px; padding:10px 14px; border-radius:8px;
      background:var(--text); color:var(--card-background-color,#fff); font-size:.9em; }
    .toast span { flex:1 1 auto; min-width:0; overflow-wrap:anywhere; }
    .toast button { font-weight:600; min-height:32px; padding:0 6px; text-decoration:underline; text-underline-offset:3px; }
    [hidden] { display:none !important; }

    @media (hover:hover) and (pointer:fine) {
      .head:hover, .more:hover, .round:hover, .chip:hover { background:var(--soft); }
      .main:hover b { text-decoration:underline; text-underline-offset:3px; }
      .list .round.hide { opacity:0; }
      .list .row:hover .round.hide, .list .row:focus-within .round.hide { opacity:1; }
    }
    @container (max-width:380px) {
      .tabs.many .tab span { display:none; }
      .bar { width:48px; }
    }
    @media (prefers-reduced-motion:reduce) { .head .chev { transition:none; } }
  `;

  class ManagerCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${STYLE}</style><ha-card><div class="content">
        <div class="tabs" role="tablist"></div><div class="chips"></div>
        <div class="tools"><ha-icon icon="mdi:magnify"></ha-icon><input type="search" placeholder="Name, Bereich oder Entität" aria-label="Suchen">
          <button class="round" data-all="1" title="Alle aufklappen" aria-label="Alle aufklappen"><ha-icon icon="mdi:unfold-more-horizontal"></ha-icon></button>
          <button class="round" data-all="0" title="Alle zuklappen" aria-label="Alle zuklappen"><ha-icon icon="mdi:unfold-less-horizontal"></ha-icon></button></div>
        <div class="body"></div><div class="toast" role="status" hidden></div></div></ha-card>`;
      const $ = (selector) => this.shadowRoot.querySelector(selector);
      this._el = { card: $("ha-card"), tabs: $(".tabs"), chips: $(".chips"), tools: $(".tools"), input: $("input"), body: $(".body"), toast: $(".toast") };
      this._html = {};
      this._items = {};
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
      const labels = { ansicht: "Anzeigen", titel: "Überschrift", offen: "Gruppen anfangs aufgeklappt", filter: "Ausblenden in der Karte erlauben (nur Administratoren)" };
      return {
        schema: [
          { name: "ansicht", default: "alle", selector: { select: { mode: "dropdown", options: [
            { value: "alle", label: "Signalstärke und Temperatur" },
            { value: "signal", label: "Nur Signalstärke" },
            { value: "temperatur", label: "Nur Temperatur" },
          ] } } },
          { name: "titel", selector: { text: {} } },
          { name: "offen", default: false, selector: { boolean: {} } },
          { name: "filter", default: true, selector: { boolean: {} } },
        ],
        computeLabel: (field) => labels[field.name],
      };
    }
    getCardSize() { return 6; }
    getGridOptions() { return { columns: 12, min_columns: 6 }; }
    setConfig(config) {
      const { ansicht = "alle" } = config;
      if (!CHOICES[ansicht]) throw new Error(`Unbekannte Ansicht „${ansicht}“. Möglich: ${Object.keys(CHOICES).join(", ")}`);
      this._config = config;
      this._views = CHOICES[ansicht];
      if (!this._views.includes(this._view)) this._view = this._views[0];
      const title = config.titel ?? (this._views.length > 1 ? "Wifi Geräte Manager" : VIEWS[this._view].title);
      this._el.card.header = title || undefined;
      this._el.card.classList.toggle("titled", Boolean(title));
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
    /* Welche Sensoren gehören dazu, und welche sind ausgeblendet? */
    _collect() {
      if (!this._hass || !this._settings) return;
      const { states, entities = {}, devices = {}, areas = {} } = this._hass;
      const sensors = Object.keys(states).filter((id) => id.startsWith("sensor."));
      for (const view of this._views) {
        const { include, exclude, exclude_patterns } = this._settings[view];
        const wanted = matcher(include);
        const unwanted = matcher(exclude_patterns);
        const items = sensors.filter(wanted).map((id) => {
          const entity = entities[id];
          const device = devices[entity?.device_id];
          const full = states[id].attributes.friendly_name || id;
          const links = (device?.connections || []).map(([kind]) => kind);
          const radio = links.includes("mac") ? "" : links.find((kind) => kind === "bluetooth" || kind === "zigbee");
          return {
            id, full, name: full.replace(VIEWS[view].suffix, "").trim() || full,
            info: [areas[entity?.area_id || device?.area_id]?.name, device?.model].filter(Boolean).join(" · "),
            radio, hidden: exclude.includes(id), pattern: unwanted(id),
          };
        });
        // Gleiche Kurznamen sagen nichts, dann lieber der ganze Name
        const names = new Map();
        for (const item of items) names.set(item.name, (names.get(item.name) || 0) + 1);
        for (const item of items) if (names.get(item.name) > 1) item.name = item.full;
        this._items[view] = items.sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
      }
      this._tracked = [...new Set(this._views.flatMap((view) => this._items[view].filter((i) => !i.hidden && !i.pattern).map((i) => i.id)))];
    }
    /* Aktuelle Werte der sichtbaren Sensoren mit Stufe und Gruppe */
    _measure(view) {
      const kind = VIEWS[view];
      const { step, cold, warn, bad } = this._settings[view];
      return this._items[view].filter((item) => !item.hidden && !item.pattern).map((item) => {
        const state = this._hass.states[item.id];
        const unit = state?.attributes.unit_of_measurement;
        if (!state || ["unavailable", "unknown"].includes(state.state)) return { ...item, level: "none", group: "none", text: "–" };
        const raw = state.state.trim() === "" ? NaN : Number(state.state);
        const text = this._hass.formatEntityState?.(state) ?? `${state.state} ${unit || ""}`;
        if (!Number.isFinite(raw) || !kind.fits(raw, unit)) return { ...item, level: "other", group: "other", text };
        const value = kind.round(raw);
        const worse = (limit) => (value - limit) * kind.worse >= 0;
        const band = kind.band(value, step);
        return { ...item, value, text, level: worse(bad) ? "bad" : worse(warn) ? "warn" : value < cold ? "cold" : "good", group: band, label: kind.label(band, step, unit) };
      });
    }
    get _admin() { return this._hass?.user?.is_admin && this._config.filter !== false; }
    _matches(item) {
      return !this._query || [item.full, item.info, item.id].some((text) => text.toLowerCase().includes(this._query));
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
      const data = Object.fromEntries(this._views.map((view) => [view, this._measure(view)]));
      if (this._view === FILTER && !this._admin) this._view = this._views[0];
      const tabs = [...this._views, ...(this._admin ? [FILTER] : [])];
      this._el.tabs.hidden = tabs.length < 2;
      this._el.tabs.classList.toggle("many", tabs.length > 2);
      this._put("tabs", tabs.map((view) => {
        const { name, icon } = VIEWS[view] || { name: "Ausblenden", icon: "mdi:eye-off-outline" };
        const bad = data[view]?.filter((item) => item.level === "bad").length;
        const on = view === this._view;
        return `<button class="tab ${on ? "on" : ""}" role="tab" aria-selected="${on}" aria-label="${name}" title="${name}" data-key="tab-${view}" data-tab="${view}">
          <ha-icon icon="${icon}"></ha-icon><span>${name}</span>${bad ? `<em title="${VIEWS[view].levels.bad}">${bad}</em>` : ""}</button>`;
      }).join(""));
      if (this._view === FILTER) this._renderFilter();
      else this._renderList(data[this._view]);
    }
    _chips(list) {
      this._put("chips", list.map(([key, count, text, level]) =>
        `<button class="chip ${count && level ? level : ""} ${key === this._chip ? "on" : ""}" aria-pressed="${key === this._chip}" data-key="chip-${key}" data-chip="${key}"><b>${count}</b>${text}</button>`
      ).join(""));
    }
    _isOpen(key) {
      // Gesuchtes gleich zeigen, ohne die gemerkten Gruppen zu ändern
      return this._query || this._chip ? this._found.get(key) ?? true : MEMORY.get(key) ?? Boolean(this._config.offen);
    }
    _toggle(key, open) { (this._query || this._chip ? this._found : MEMORY).set(key, open); }
    _group({ key, icon, level, label, note, count }, rows) {
      const open = this._isOpen(key);
      return `<section class="group"><button class="head ${level}" aria-expanded="${open}" data-key="${esc(key)}" data-group="${esc(key)}">
        <ha-icon icon="${icon}"></ha-icon><span class="label">${label}${note ? `<small>${note}</small>` : ""}</span><span class="count">${count}</span><ha-icon class="chev" icon="mdi:chevron-down"></ha-icon></button>
        ${open ? `<div class="rows">${rows()}</div>` : ""}</section>`;
    }
    _renderList(items) {
      const view = this._view;
      const { levels, icons, worse, fill } = VIEWS[view];
      const count = (level) => items.filter((item) => item.level === level).length;
      const { warn, bad } = this._settings[view];
      this._chips([
        ["", items.length, "Teilnehmer"], ["bad", count("bad"), levels.bad, "bad"],
        ...(warn === bad ? [] : [["warn", count("warn"), levels.warn, "warn"]]),
        ["good", count("good"), levels.good, "good"],
        ...(levels.cold ? [["cold", count("cold"), levels.cold, "cold"]] : []),
        ["none", count("none"), levels.none, "bad"],
      ]);
      const groups = new Map();
      for (const item of items) {
        if ((this._chip && item.level !== this._chip) || !this._matches(item)) continue;
        if (!groups.has(item.group)) groups.set(item.group, []);
        groups.get(item.group).push(item);
      }
      // Schlechteste Werte zuerst, ohne Wert ganz unten
      const rank = (group) => (group === "none" ? -1e6 : group === "other" ? -2e6 : group);
      const html = [...groups].sort(([a], [b]) => rank(b) - rank(a)).map(([group, list]) => {
        const found = ["bad", "warn", "cold", "good"].filter((name) => list.some((item) => item.level === name));
        const level = found[0] || list[0].level;
        const banded = typeof group === "number";
        return this._group(
          { key: `${view}:${group}`, icon: icons[level], level, count: list.length,
            label: banded ? list[0].label : levels[group], note: banded ? found.map((name) => levels[name]).join(", ") : "" },
          () => list.sort((a, b) => (b.value - a.value) * worse || 0).map((item) => {
            const radio = view === "signal" && item.radio;
            return `<div class="row ${item.level}"><button class="main" data-key="${item.id}" data-info="${item.id}" title="${esc(item.full)}">
              <ha-icon icon="${radio ? `mdi:${radio}` : icons[item.level]}"></ha-icon><span class="text"><b>${esc(item.name)}</b><small>${esc(item.info || item.id)}</small></span>
              <span class="value"><span class="pill">${esc(item.text)}</span>${item.value === undefined ? "" : `<span class="bar"><i style="width:${Math.min(100, Math.max(4, fill(item.value))).toFixed(0)}%"></i></span>`}</span></button>
              ${this._admin ? `<button class="round hide" data-key="hide-${item.id}" data-hide="${view}" data-id="${item.id}" title="Ausblenden" aria-label="${esc(item.name)} ausblenden"><ha-icon icon="mdi:eye-off-outline"></ha-icon></button>` : ""}</div>`;
          }).join("")
        );
      });
      const nothing = this._query || this._chip ? "Nichts gefunden." : "Kein Sensor passt zu den eingestellten Mustern.";
      this._put("body", html.length ? `<div class="groups list">${html.join("")}</div>` : `<p class="empty">${nothing}</p>`);
    }
    _renderFilter() {
      const all = this._views.flatMap((view) => this._items[view]);
      const hidden = all.filter((item) => item.hidden || item.pattern).length;
      this._chips([["", all.length, "Gefunden"], ["hidden", hidden, "Ausgeblendet"]]);
      const html = this._views.map((view) => {
        const list = this._items[view].filter((item) => (!this._chip || item.hidden || item.pattern) && this._matches(item));
        if (!list.length) return "";
        const off = this._items[view].filter((item) => item.hidden || item.pattern).length;
        return this._group(
          { key: `filter:${view}`, icon: VIEWS[view].icon, level: "", label: VIEWS[view].name, note: `${off} ausgeblendet`, count: list.length },
          () => list.map((item) => {
            const off = item.hidden || item.pattern;
            const locked = item.pattern && !item.hidden;
            const action = item.hidden ? "einblenden" : "ausblenden";
            return `<div class="row ${off ? "off" : ""}"><button class="main" data-key="${item.id}" data-info="${item.id}"><span class="text"><b>${esc(item.name)}</b>
              <small>${item.pattern ? `Ausgeblendet durch Muster ${esc(item.pattern)}` : esc(item.id)}</small></span></button>
              ${locked ? `<span class="round" title="Über das Muster ausgeblendet"><ha-icon icon="mdi:eye-off"></ha-icon></span>`
                : `<button class="round hide" data-key="hide-${item.id}" data-hide="${view}" data-id="${item.id}" ${item.hidden ? "data-show" : ""} title="${action}" aria-label="${esc(item.name)} ${action}"><ha-icon icon="${item.hidden ? "mdi:eye-off" : "mdi:eye-outline"}"></ha-icon></button>`}</div>`;
          }).join("")
        );
      }).join("");
      this._put("body", `${html ? `<div class="groups">${html}</div>` : `<p class="empty">${this._query || !this._chip ? "Nichts gefunden." : "Nichts ausgeblendet."}</p>`}
        <button class="more" data-key="more" data-settings><ha-icon icon="mdi:cog"></ha-icon>Muster, Gruppen und Grenzwerte einstellen</button>`);
    }

    /* ---- Bedienung ---- */
    _click(ev) {
      const target = ev.target.closest("button");
      if (!target) return;
      const { tab, chip, group, all, info, hide, id, settings, undo } = target.dataset;
      if (tab) {
        this._view = tab;
        this._chip = this._query = this._el.input.value = "";
        this._found.clear();
      } else if (chip !== undefined) {
        this._chip = this._chip === chip ? "" : chip;
        this._found.clear();
      } else if (group) this._toggle(group, !this._isOpen(group));
      else if (all) this._el.body.querySelectorAll("[data-group]").forEach((el) => this._toggle(el.dataset.group, all === "1"));
      else if (info) return this._fire("hass-more-info", { entityId: info });
      else if (hide) return this._hide(hide, id, target.dataset.show === undefined);
      else if (undo) return this._hide(undo, id, false);
      else if (settings !== undefined) {
        history.pushState(null, "", `/config/integrations/integration/${DOMAIN}`);
        return this._fire("location-changed", { replace: false });
      }
      this._pressed = false;
      this._render();
    }
    _fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail })); }
    async _hide(category, id, hidden) {
      this._pressed = false;
      const name = this._items[category].find((item) => item.id === id)?.name || id;
      try {
        await this._hass.callWS({ type: `${DOMAIN}/hide`, category, entity_id: id, hidden });
        this._toast(hidden ? `<span>${esc(name)} ausgeblendet</span><button data-undo="${category}" data-id="${esc(id)}">Rückgängig</button>` : "");
      } catch {
        this._toast(`<span>${esc(name)} konnte nicht geändert werden.</span>`);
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
      this._card.setConfig({ titel: "" });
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
    description: "Signalstärke und Temperatur aller Teilnehmer in aufklappbaren Gruppen",
    preview: true,
  });
})();

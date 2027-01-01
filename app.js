const ZONES = [
  { id: "Asia/Karachi", label: "PKT", city: "Karachi" },
  { id: "America/New_York", label: "EST/EDT", city: "New York" },
  { id: "America/Los_Angeles", label: "PST/PDT", city: "Los Angeles" },
  { id: "Europe/London", label: "GMT/BST", city: "London" },
  { id: "Asia/Dubai", label: "GST", city: "Dubai" },
  { id: "Asia/Tokyo", label: "JST", city: "Tokyo" },
  { id: "Asia/Singapore", label: "SGT", city: "Singapore" },
  { id: "Europe/Berlin", label: "CET/CEST", city: "Berlin" },
  { id: "Australia/Sydney", label: "AEST/AEDT", city: "Sydney" }
];
const STORAGE_KEY = "zonesync_active_zones_v1";
const $ = (id) => document.getElementById(id);

const state = {
  baseZone: "Asia/Karachi",
  date: "",
  time: "18:00",
  workStart: 9,
  workEnd: 17,
  hour12: false,
  zones: JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || [
    "Asia/Karachi", "America/New_York", "America/Los_Angeles", "Europe/London", "Asia/Dubai"
  ]
};

let liveMode = true;

const pad = (n) => String(n).padStart(2, "0");
const zoneMeta = (id) => ZONES.find((z) => z.id === id) || { id, label: id, city: id };

function partsInZone(dateObj, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  });
  const map = Object.fromEntries(fmt.formatToParts(dateObj).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  const hour = Number(map.hour) % 24;
  return { ymd: `${map.year}-${map.month}-${map.day}`, hour, minute: Number(map.minute), second: Number(map.second) };
}

function baseDateToUtc(ymd, hm, timeZone) {
  const [y, m, d] = ymd.split("-").map(Number);
  const [hh, mm] = hm.split(":").map(Number);
  let guess = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 3; i++) {
    const p = partsInZone(new Date(guess), timeZone);
    const actual = Date.UTC(...p.ymd.split("-").map(Number).map((v, idx) => idx === 1 ? v - 1 : v), p.hour, p.minute);
    guess += Date.UTC(y, m - 1, d, hh, mm) - actual;
  }
  return new Date(guess);
}

function formatClock(dateObj, timeZone, hour12) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone, hour: "numeric", minute: "2-digit", second: "2-digit", hour12
  }).format(dateObj);
}

function dayDelta(baseYmd, targetYmd) {
  const a = Date.parse(`${baseYmd}T00:00:00Z`), b = Date.parse(`${targetYmd}T00:00:00Z`);
  if (b > a) return "Next day";
  if (b < a) return "Prev day";
  return "Same day";
}

function hourStatus(hour) {
  if (hour >= state.workStart && hour < state.workEnd) return "work";
  if (hour === state.workStart - 1 || hour === state.workEnd) return "edge";
  return "off";
}

function saveZones() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.zones));
}

function populateSelects() {
  $("base-zone").innerHTML = ZONES.map((z) => `<option value="${z.id}">${z.city} (${z.label})</option>`).join("");
  $("add-zone-select").innerHTML = ZONES.map((z) => `<option value="${z.id}">${z.city} (${z.label})</option>`).join("");
  const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${pad(h)}:00</option>`).join("");
  $("work-start").innerHTML = hours;
  $("work-end").innerHTML = hours;
  syncControls();
}

function syncControls() {
  $("base-zone").value = state.baseZone;
  $("base-date").value = state.date;
  $("base-time").value = state.time;
  $("work-start").value = state.workStart;
  $("work-end").value = state.workEnd;
  $("format-toggle").textContent = state.hour12 ? "12h" : "24h";
}

function updateHero(utcDate) {
  const z = zoneMeta(state.baseZone);
  $("hero-clock").textContent = formatClock(utcDate, state.baseZone, state.hour12);
  $("hero-sub").textContent = `${z.city} (${z.label}) · ${liveMode ? "Live Sync" : "Preview Mode"}`;
}

function renderCards(utcDate, baseParts) {
  const grid = $("zone-grid");
  grid.innerHTML = state.zones.map((id) => {
    const z = zoneMeta(id);
    const p = partsInZone(utcDate, id);
    const status = hourStatus(p.hour);
    const delta = id === state.baseZone ? "Base" : dayDelta(baseParts.ymd, p.ymd);
    const label = status === "work" ? "Work" : status === "edge" ? "Edge" : "Off";
    return `
      <article class="zone-card glass" data-zone="${id}">
        <div class="zone-top">
          <span class="zone-meta">${z.city} · ${z.label}</span>
          <span class="badge ${status}">${label}</span>
        </div>
        <div class="zone-time">${formatClock(utcDate, id, state.hour12)}</div>
        <div class="zone-meta">${p.ymd} · ${delta}</div>
        <div class="card-actions">
          <button type="button" data-action="copy">Copy</button>
          <button type="button" data-action="base">Make Base</button>
          ${state.zones.length > 1 ? '<button type="button" data-action="remove">Remove</button>' : ""}
        </div>
      </article>`;
  }).join("");
}

function renderOverlap(baseParts) {
  const bar = $("overlap-bar");
  const scores = [];
  let best = [];
  for (let h = 0; h < 24; h++) {
    const probe = baseDateToUtc(state.date, `${pad(h)}:${pad(baseParts.minute)}`, state.baseZone);
    const inWork = state.zones.filter((id) => hourStatus(partsInZone(probe, id).hour) === "work").length;
    const ratio = inWork / state.zones.length;
    scores.push({ h, inWork, ratio });
    if (inWork === state.zones.length) best.push(h);
  }
  bar.innerHTML = scores.map(({ h, inWork, ratio }) => {
    const bg = ratio === 1 ? "rgba(16,185,129,0.75)" : ratio >= 0.5 ? "rgba(245,158,11,0.55)" : "rgba(107,45,59,0.55)";
    const active = h === baseParts.hour ? "active" : "";
    return `<button type="button" class="hour-slot ${active}" data-hour="${h}" style="background:${bg}" title="${pad(h)}:00 (${inWork}/${state.zones.length} in work hours)">${h}</button>`;
  }).join("");
  $("overlap-text").textContent = best.length
    ? `Full overlap hours (${state.baseZone.split("/")[1]}): ${best.map((h) => `${pad(h)}:00`).join(", ")}`
    : "No hour puts all active zones inside work hours simultaneously—click a gold slot to inspect partial overlap.";
}

function getDisplayUtc() {
  if (liveMode) {
    const now = new Date();
    const p = partsInZone(now, state.baseZone);
    state.date = p.ymd;
    state.time = `${pad(p.hour)}:${pad(p.minute)}`;
    return now;
  }
  return baseDateToUtc(state.date, state.time, state.baseZone);
}

function render() {
  if (!state.date) state.date = new Date().toISOString().slice(0, 10);
  const utcDate = getDisplayUtc();
  const baseParts = partsInZone(utcDate, state.baseZone);
  syncControls();
  updateHero(utcDate);
  renderCards(utcDate, baseParts);
  renderOverlap(baseParts);
}

function copyText(text, btn) {
  navigator.clipboard?.writeText(text).then(() => {
    const prev = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = prev), 1200);
  }).catch(() => {});
}

function bindEvents() {
  $("base-zone").addEventListener("change", (e) => { state.baseZone = e.target.value; render(); });
  $("base-date").addEventListener("change", (e) => { liveMode = false; state.date = e.target.value; render(); });
  $("base-time").addEventListener("input", (e) => { if (e.target.value) { liveMode = false; state.time = e.target.value; render(); } });
  $("work-start").addEventListener("change", (e) => { state.workStart = Number(e.target.value); render(); });
  $("work-end").addEventListener("change", (e) => { state.workEnd = Number(e.target.value); render(); });
  $("format-toggle").addEventListener("click", () => { state.hour12 = !state.hour12; syncControls(); render(); });
  $("now-btn").addEventListener("click", () => {
    liveMode = true;
    const now = new Date();
    const p = partsInZone(now, state.baseZone);
    state.date = p.ymd;
    state.time = `${pad(p.hour)}:${pad(p.minute)}`;
    syncControls();
    render();
  });
  $("add-zone-btn").addEventListener("click", () => {
    const id = $("add-zone-select").value;
    if (!state.zones.includes(id)) { state.zones.push(id); saveZones(); render(); }
  });
  $("zone-grid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    const card = e.target.closest(".zone-card");
    if (!btn || !card) return;
    const id = card.dataset.zone;
    const action = btn.dataset.action;
    const utcDate = getDisplayUtc();
    if (action === "copy") {
      copyText(`${zoneMeta(id).label}: ${formatClock(utcDate, id, state.hour12)}`, btn);
    } else if (action === "base") {
      state.baseZone = id; syncControls(); render();
    } else if (action === "remove" && state.zones.length > 1) {
      state.zones = state.zones.filter((z) => z !== id); saveZones(); render();
    }
  });
  $("overlap-bar").addEventListener("click", (e) => {
    const slot = e.target.closest(".hour-slot");
    if (!slot) return;
    liveMode = false;
    const [, mm] = state.time.split(":");
    state.time = `${pad(Number(slot.dataset.hour))}:${mm || "00"}`;
    syncControls(); render();
  });
  $("copy-summary").addEventListener("click", (e) => {
    const utcDate = getDisplayUtc();
    const line = state.zones.map((id) => `${zoneMeta(id).label} ${formatClock(utcDate, id, state.hour12)}`).join(" | ");
    copyText(line, e.target);
  });
}

function tick() {
  if (!liveMode) return;
  const now = new Date();
  const baseParts = partsInZone(now, state.baseZone);
  state.date = baseParts.ymd;
  state.time = `${pad(baseParts.hour)}:${pad(baseParts.minute)}`;
  $("base-time").value = state.time;
  updateHero(now);
  renderCards(now, baseParts);
}

populateSelects();
bindEvents();
render();
setInterval(tick, 1000);
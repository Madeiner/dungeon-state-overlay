/**
 * Dungeon State Overlay
 *
 * - Borderless overlay you drag by clicking on the image and resize with the mouse wheel.
 * - Position and size are saved per client, so the GM and every player can differ.
 * - The GM gets 7 buttons (SL, 1-5, X) plus TR (trigger) attached to the image, on the chosen side,
 *   and a minimize control.
 * - TR: on every client the image slowly grows toward the center and vibrates; the GM picks the
 *   odds (out of 6), a d6 is rolled and, on success, the alert advances to the next image.
 * - Optional burst and falling-drops effects.
 *
 * Syncing: world settings. When the GM changes one, onChange fires on every connected client.
 */

const ID = "dungeon-state-overlay";
const ASSET_DIR = `modules/${ID}/assets`;
// Images bundled with the module, used until the GM saves their own variants
const DEFAULT_VARIANTS = [
  { id: "v0", label: "Asleep", src: `${ASSET_DIR}/state-0-sl.png` },
  { id: "v1", label: "Curious", src: `${ASSET_DIR}/state-1.png` },
  { id: "v2", label: "Shy", src: `${ASSET_DIR}/state-2.png` },
  { id: "v3", label: "Scared", src: `${ASSET_DIR}/state-3.png` },
  { id: "v4", label: "Hiding", src: `${ASSET_DIR}/state-4.png` },
  { id: "v5", label: "Worried", src: `${ASSET_DIR}/state-5.png` },
  { id: "v6", label: "Melancholy in the ruins", src: `${ASSET_DIR}/state-6-x.png` }
];
const SLOT_LABELS = ["SL", "1", "2", "3", "4", "5", "X"]; // SL = sleep, X = death
const SLOTS = SLOT_LABELS.length; // slots v0..v6
const DEAD_ID = "v6";             // the death slot (X)
const VIDEO_EXT = /\.(webm|mp4|m4v|ogv)(\?.*)?$/i;

// [x, y] as a 0..1 fraction of the free space on screen
const ANCHORS = {
  "top-left": [0, 0], "top-center": [0.5, 0], "top-right": [1, 0],
  "center-left": [0, 0.5], "center": [0.5, 0.5], "center-right": [1, 0.5],
  "bottom-left": [0, 1], "bottom-center": [0.5, 1], "bottom-right": [1, 1]
};

const { ApplicationV2 } = foundry.applications.api;

const get = (key) => game.settings.get(ID, key);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
));

const SLOT_OPTIONS = SLOT_LABELS.map((label, i) => ({ value: i, label }));

/**
 * Advanced settings: registered below without appearing in the main settings list,
 * and editable from the "Advanced settings" submenu.
 */
const ADVANCED = [
  {
    title: "Fade between images",
    fields: [
      {
        key: "fadeMode", type: "select", default: "overlap", label: "Fade type",
        hint: "Overlap: the new image appears on top of the old one (avoids a flash). Crossfade: the two swap opacity. Through black: the old image becomes a black silhouette and the new one emerges from it.",
        options: [
          { value: "overlap", label: "Overlap (recommended)" },
          { value: "alpha", label: "Classic crossfade" },
          { value: "black", label: "Through black" }
        ]
      },
      { key: "fade", type: "range", default: 600, min: 0, max: 3000, step: 50, label: "Duration for normal changes (ms)", hint: "0 = instant swap.", onChange: () => refresh() },
      { key: "fadeTrigger", type: "range", default: 1500, min: 0, max: 5000, step: 100, label: "Duration when it changes during a trigger (ms)" },
      {
        key: "layer", type: "select", default: "below", label: "Layer",
        hint: "If the overlay ends up above or below parts of the interface in a strange way, try the other option.",
        options: [
          { value: "below", label: "Above the map, below the interface" },
          { value: "above", label: "Above the interface" }
        ],
        onChange: () => refresh()
      }
    ]
  },
  {
    title: "Trigger – movement",
    fields: [
      { key: "pulseApproach", type: "range", default: 4500, min: 500, max: 15000, step: 100, label: "Approach to the center (ms)", hint: "How long the image takes to grow and drift toward the center of the screen." },
      { key: "pulseTravel", type: "range", default: 60, min: 0, max: 100, step: 5, label: "Travel toward the center (%)", hint: "0 = grows in place, 100 = reaches the center." },
      { key: "pulseScale", type: "range", default: 1.6, min: 1.1, max: 3, step: 0.1, label: "Maximum scale (×)", hint: "The image never grows beyond the screen anyway." },
      { key: "pulseReturn", type: "range", default: 1200, min: 300, max: 5000, step: 100, label: "Return to place (ms)" },
      { key: "pulseHold", type: "range", default: 800, min: 0, max: 5000, step: 100, label: "Pause after the change, before returning (ms)", hint: "If the alert advances, how long the new image stays enlarged." }
    ]
  },
  {
    title: "Trigger – vibration",
    fields: [
      { key: "shakeAmp", type: "range", default: 4, min: 0, max: 12, step: 0.5, label: "Maximum vibration (px)", hint: "Amplitude at level 5. 0 = no vibration." },
      { key: "shakeMin", type: "range", default: 25, min: 0, max: 100, step: 5, label: "Vibration at SL (% of maximum)", hint: "Grows linearly from SL to level 5. 100 = always the same." },
      { key: "shakeCycle", type: "range", default: 300, min: 100, max: 1000, step: 25, label: "Vibration speed (ms per cycle)", hint: "Lower = faster. At the first levels it is up to 50% slower." }
    ]
  },
  {
    title: "Trigger – dice roll",
    fields: [
      { key: "triggerPublic", type: "bool", default: false, label: "Show the roll to players in chat", hint: "If off, the trigger's d6 is only visible to the GM." }
    ]
  },
  {
    title: "Effects",
    fields: [
      { key: "burstEffect", type: "bool", default: true, label: "Burst when the alert advances", hint: "White; black when reaching X." },
      { key: "dropsEffect", type: "bool", default: true, label: "Drops falling from the face", onChange: () => onDropsChanged() },
      { key: "dropsFrom", type: "select", numeric: true, default: 3, label: "Drops – from level", options: SLOT_OPTIONS, onChange: () => onDropsChanged() },
      { key: "dropsTo", type: "select", numeric: true, default: 5, label: "Drops – up to level", options: SLOT_OPTIONS, onChange: () => onDropsChanged() },
      {
        key: "dropsIntensity", type: "range", default: 100, min: 25, max: 300, step: 5, label: "Drops intensity (%)",
        hint: "Size, number and speed. While the trigger is waiting, the drops intensify even more.",
        onChange: () => onDropsChanged()
      }
    ]
  }
];
const ADVANCED_FIELDS = ADVANCED.flatMap((section) => section.fields);

/* -------------------------------------------------------------------------- */
/*  Data                                                                    */
/* -------------------------------------------------------------------------- */

function getVariants() {
  try {
    const list = JSON.parse(get("variants"));
    if (!Array.isArray(list)) return [];
    return list.filter((v) => v && /^v[0-6]$/.test(v.id) && v.src);
  } catch (e) {
    return [];
  }
}

function mediaUrl(src) {
  return /^(https?:)?\/\//i.test(src) ? src : foundry.utils.getRoute(src);
}

function preload() {
  for (const v of getVariants()) {
    if (VIDEO_EXT.test(v.src)) continue;
    const img = new Image();
    img.src = mediaUrl(v.src);
  }
}

/* -------------------------------------------------------------------------- */
/*  Local state                                                             */
/* -------------------------------------------------------------------------- */

let root = null;
let stage = null;
let controls = null;
let layout = null;       // { x, y, w }  x,y: 0..1 of the free space; w: fraction of the screen width
let currentKey = null;
let initialized = false;
let saveTimer = null;

function readLayout() {
  try {
    const o = JSON.parse(get("layout"));
    if (o && Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.w)) {
      return { x: clamp(o.x, 0, 1), y: clamp(o.y, 0, 1), w: clamp(o.w, 0.02, 1) };
    }
  } catch (e) { /* fall back to the defaults */ }
  const [ax, ay] = ANCHORS[get("defaultAnchor")] ?? ANCHORS["top-right"];
  return { x: ax, y: ay, w: clamp((Number(get("defaultWidth")) || 20) / 100, 0.02, 1) };
}

function saveLayoutNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (layout) game.settings.set(ID, "layout", JSON.stringify(layout));
}

function saveLayoutSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveLayoutNow, 400);
}

async function resetMine() {
  clearTimeout(saveTimer);
  saveTimer = null;
  await game.settings.set(ID, "layout", "");
  layout = readLayout();
  applySettings();
}

/** Applies a global reset requested by the GM that this client has not applied yet. */
async function applyResetIfNeeded() {
  const token = get("resetToken");
  if (!token || token === get("lastReset")) return;
  await game.settings.set(ID, "lastReset", token);
  await resetMine();
}

/* -------------------------------------------------------------------------- */
/*  Building and positioning                                                */
/* -------------------------------------------------------------------------- */

function ensureRoot() {
  if (root?.isConnected) return root;

  root = document.createElement("div");
  root.id = "dso-overlay";

  stage = document.createElement("div");
  stage.className = "dso-stage";
  stage.addEventListener("pointerdown", startDrag);
  stage.addEventListener("wheel", onWheel, { passive: false });
  root.append(stage);

  controls = null;
  if (game.user.isGM) {
    controls = document.createElement("div");
    controls.className = "dso-controls";
    controls.addEventListener("click", onControlsClick);
    // can also be dragged by the bar background (not by the buttons)
    controls.addEventListener("pointerdown", (ev) => {
      if (!ev.target.closest("button")) startDrag(ev);
    });
    root.append(controls);
  }

  document.body.append(root);
  new ResizeObserver(() => applyPosition()).observe(root);
  currentKey = null;
  return root;
}

function applyPosition() {
  if (!root || !layout) return;
  const maxL = Math.max(0, window.innerWidth - root.offsetWidth);
  const maxT = Math.max(0, window.innerHeight - root.offsetHeight);
  root.style.left = `${layout.x * maxL}px`;
  root.style.top = `${layout.y * maxT}px`;
  stage.style.setProperty("--dso-u", `${stage.offsetWidth / 100}px`);
}

/** Places the overlay in pixels (clamped to the screen) and updates the savable fractions. */
function placePx(left, top) {
  const maxL = Math.max(0, window.innerWidth - root.offsetWidth);
  const maxT = Math.max(0, window.innerHeight - root.offsetHeight);
  layout.x = maxL ? clamp(left / maxL, 0, 1) : 0;
  layout.y = maxT ? clamp(top / maxT, 0, 1) : 0;
  applyPosition();
}

function isMini() {
  return game.user.isGM && get("minimized");
}

function applySettings() {
  const r = ensureRoot();
  if (!layout) layout = readLayout();

  stage.style.width = isMini()
    ? `${Number(get("miniWidth")) || 90}px`
    : `${layout.w * 100}vw`;
  stage.style.opacity = String(get("opacity"));

  r.style.setProperty("--dso-fade", `${Number(get("fade")) || 0}ms`);
  r.style.setProperty("--dso-z", get("layer") === "above" ? "9000" : "10");
  r.dataset.side = get("side");
  r.classList.toggle("dso-locked", Boolean(get("locked")));
  applyPosition();
}

/* -------------------------------------------------------------------------- */
/*  Dragging and resizing                                                   */
/* -------------------------------------------------------------------------- */

function startDrag(ev) {
  if (ev.button !== 0 || get("locked")) return;
  ev.preventDefault();

  const rect = root.getBoundingClientRect();
  const sx = ev.clientX;
  const sy = ev.clientY;
  root.classList.add("dso-dragging");

  const move = (e) => placePx(rect.left + e.clientX - sx, rect.top + e.clientY - sy);
  const end = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    root.classList.remove("dso-dragging");
    saveLayoutNow();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

function onWheel(ev) {
  if (get("locked") || isMini()) return;
  ev.preventDefault();

  const rect = root.getBoundingClientRect();
  const factor = ev.deltaY < 0 ? 1.06 : 1 / 1.06;
  layout.w = clamp(layout.w * factor, 0.03, 1);
  stage.style.width = `${layout.w * 100}vw`;

  // keep the top-left corner fixed
  requestAnimationFrame(() => {
    placePx(rect.left, rect.top);
    saveLayoutSoon();
  });
}

/* -------------------------------------------------------------------------- */
/*  Overlay content                                                         */
/* -------------------------------------------------------------------------- */

function createMedia(src) {
  const url = mediaUrl(src);
  let el;
  if (VIDEO_EXT.test(src)) {
    el = document.createElement("video");
    el.autoplay = true;
    el.loop = true;
    el.muted = true;
    el.playsInline = true;
    el.src = url;
    el.play?.().catch(() => {});
  } else {
    el = document.createElement("img");
    el.src = url;
    el.alt = "";
    el.draggable = false;
  }
  el.classList.add("dso-layer");
  return el;
}

/** Aspect ratio (width / height) of a loaded image or video element, or null. */
function mediaRatio(el) {
  const r = el instanceof HTMLVideoElement
    ? el.videoWidth / el.videoHeight
    : el.naturalWidth / el.naturalHeight;
  return Number.isFinite(r) && r > 0 ? r : null;
}

const ratioCache = new Map();

/** Aspect ratio of an image or video file (cached). Resolves to null if it cannot be measured. */
function getRatio(src) {
  if (ratioCache.has(src)) return Promise.resolve(ratioCache.get(src));
  return new Promise((resolve) => {
    let timer = null;
    const done = (r) => {
      clearTimeout(timer);
      const v = Number.isFinite(r) && r > 0 ? r : null;
      if (v) ratioCache.set(src, v);
      resolve(v);
    };
    timer = setTimeout(() => done(null), 3000);
    if (VIDEO_EXT.test(src)) {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.addEventListener("loadedmetadata", () => done(v.videoWidth / v.videoHeight), { once: true });
      v.addEventListener("error", () => done(null), { once: true });
      v.src = mediaUrl(src);
    } else {
      const img = new Image();
      img.onload = () => done(img.naturalWidth / img.naturalHeight);
      img.onerror = () => done(null);
      img.src = mediaUrl(src);
    }
  });
}

let lockSeq = 0;

/** Resolves when the image is decoded / the video has its metadata (or after 3 s). */
function mediaReady(el) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    const fin = () => { clearTimeout(timer); resolve(); };
    if (el instanceof HTMLVideoElement) {
      if (el.readyState >= 1) return fin();
      el.addEventListener("loadedmetadata", fin, { once: true });
      el.addEventListener("error", fin, { once: true });
    } else if (el.decode) {
      el.decode().then(fin, fin);
    } else {
      el.addEventListener("load", fin, { once: true });
      el.addEventListener("error", fin, { once: true });
    }
  });
}

async function renderOverlay() {
  ensureRoot();
  const active = getVariants().find((v) => v.id === get("activeId"));
  const show = Boolean(get("visible") && get("enabled") && active);
  const key = show ? `${active.id}|${active.src}` : "";
  if (key === currentKey) return;
  currentKey = key;
  root.classList.toggle("dso-empty", !show);
  const viaTrigger = get("trigger") === "pulse"; // is this change caused by the trigger?

  // 1) load and decode the new image while the old one stays in place
  let el = null;
  if (show) {
    el = createMedia(active.src);
    await mediaReady(el);
    if (currentKey !== key) return; // it changed again in the meantime
    const ratio = mediaRatio(el);
    if (ratio) ratioCache.set(active.src, ratio);
  }

  // during a trigger the fade can be longer
  const fade = Number(get(get("trigger") === "pulse" ? "fadeTrigger" : "fade")) || 0;
  const mode = get("fadeMode");
  const half = Math.round(fade / 2);
  const olds = [...stage.querySelectorAll(".dso-layer:not(.dso-leaving)")];

  // 2) keep the box height fixed during the swap (no jumps)
  const myLock = ++lockSeq;
  stage.style.minHeight = `${stage.offsetHeight}px`;
  setTimeout(() => { if (lockSeq === myLock) stage.style.minHeight = ""; }, fade + 500);

  if (!show) {
    // Keep the space of the hidden image. Without it the box collapses, the overlay
    // is re-positioned from its new (smaller) size and the GM buttons jump.
    const known = (olds[0] && mediaRatio(olds[0])) || (active && ratioCache.get(active.src)) || null;
    if (known) {
      stage.style.aspectRatio = String(known);
    } else if (active) {
      getRatio(active.src).then((r) => { if (r && currentKey === "") stage.style.aspectRatio = String(r); });
    }
  }

  for (const old of olds) {
    old.classList.add("dso-leaving");
    if (show && mode === "overlap") {
      // the new image appears on top of the old one, which stays opaque and only fades out at the end:
      // the parts they share (the lantern) never dim halfway through the fade
      const tail = Math.min(300, fade);
      old.style.transitionProperty = "opacity";
      old.style.transitionDuration = `${tail}ms`;
      old.style.transitionDelay = `${fade}ms`;
      old.style.opacity = "0";
      setTimeout(() => old.remove(), fade + tail + 100);
    } else if (show && mode === "black") {
      // the old image turns into a black silhouette...
      old.style.transitionProperty = "filter";
      old.style.transitionDuration = `${half}ms`;
      old.style.transitionDelay = "0ms";
      old.style.transitionTimingFunction = "ease-in";
      old.style.filter = "brightness(0)";
      setTimeout(() => old.remove(), half + 50);
    } else {
      // classic crossfade (and a plain fade-out when hiding)
      old.style.transitionProperty = "opacity";
      old.style.transitionDuration = `${fade}ms`;
      old.style.transitionDelay = "0ms";
      old.style.opacity = "0";
      setTimeout(() => old.remove(), fade + 100);
    }
  }

  if (show) {
    stage.style.aspectRatio = "";
    el.style.transitionDelay = "0ms";

    if (mode === "black" && olds.length) {
      // ...and the new one emerges from the black
      el.style.transitionProperty = "filter";
      el.style.transitionDuration = `${half}ms`;
      el.style.transitionTimingFunction = "ease-out";
      el.style.filter = "brightness(0)";
      el.style.opacity = "0";
      stage.append(el);
      setTimeout(() => {
        if (!el.isConnected || el.classList.contains("dso-leaving")) return;
        el.style.opacity = "1";
        requestAnimationFrame(() => requestAnimationFrame(() => { el.style.filter = "brightness(1)"; }));
      }, half);
    } else {
      el.style.transitionProperty = "opacity";
      el.style.transitionDuration = `${fade}ms`;
      el.style.opacity = "0";
      stage.append(el);
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = "1"; }));
    }

    // burst on the lantern if the alert advanced through the trigger
    if (initialized && viaTrigger) playBurst(false, active.id === DEAD_ID);
  }
  syncDrops();
  initialized = true;
}

function renderControls() {
  if (!controls) return;
  const list = getVariants();
  const active = get("activeId");
  const visible = get("visible");
  const mini = get("minimized");

  let html = `<span class="dso-grip" title="Drag"><i class="fa-solid fa-grip"></i></span>`;
  for (let i = 0; i < SLOTS; i++) {
    const id = `v${i}`;
    const v = list.find((x) => x.id === id);
    const on = v && visible && active === id;
    html += `<button type="button" data-v="${id}" class="${on ? "active" : ""}"
      title="${esc(v ? v.label : "Empty slot")}" ${v ? "" : "disabled"}>${SLOT_LABELS[i]}</button>`;
  }
  const trBtn = `<button type="button" class="dso-tr ${get("trigger") === "pulse" ? "active" : ""}" data-act="trigger"
    title="Trigger: have the players' actions alerted the dungeon?">TR</button>`;
  html += `
    <button type="button" data-act="mini" title="${mini ? "Expand" : "Minimize"}">
      <i class="fa-solid ${mini ? "fa-expand" : "fa-compress"}"></i></button>
    <button type="button" data-act="eye" title="${visible ? "Hide for everyone" : "Show for everyone"}">
      <i class="fa-solid ${visible ? "fa-eye-slash" : "fa-eye"}"></i></button>
    <button type="button" data-act="tools" title="Tools">
      <i class="fa-solid fa-gear"></i></button>`;
  controls.innerHTML = `<div class="dso-main">${html}</div>${trBtn}`;
}

async function onControlsClick(ev) {
  const b = ev.target.closest("button");
  if (!b || b.disabled) return;

  const act = b.dataset.act;
  if (act === "mini") return toggleMini();
  if (act === "tools") return openTools();

  // while a trigger is running the GM cannot change the image by hand
  if (get("trigger") === "pulse") {
    return ui.notifications.warn("Trigger in progress: choose the odds in the dialog.");
  }

  if (act === "trigger") return runTrigger();
  if (act === "eye") return setVisible(!get("visible"));

  if (b.dataset.v) {
    if (b.dataset.v === DEAD_ID && get("activeId") !== DEAD_ID) {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Confirm" },
        content: "<p>Set the state to <b>X</b> (death)? The image will change for all players.</p>",
        rejectClose: false
      });
      if (!ok) return;
    }
    return setActive(b.dataset.v);
  }
}

function refresh() {
  if (!game.ready) return;
  applySettings();
  renderOverlay();
  renderControls();
}

function onLayoutSettingChanged() {
  if (!game.ready) return;
  layout = readLayout();
  applySettings();
}

/* -------------------------------------------------------------------------- */
/*  Effects: burst and drops                                                */
/* -------------------------------------------------------------------------- */

/**
 * Flash and particles on the lantern when the trigger advances the alert.
 * White normally, black when the new image is X (the mushroom dies).
 */
function playBurst(force = false, dark = false) {
  if (!stage) return;
  if (!force && !(get("burstEffect") && get("effectsEnabled"))) return;
  const w = stage.offsetWidth || 200;

  // the lantern lights up white (or goes dark) and returns to normal
  // (Web Animations API: does not interfere with the stage's CSS animations)
  const from = dark
    ? "brightness(0.08) drop-shadow(0 0 2vw rgba(0, 0, 0, 0.95))"
    : "brightness(3.2) drop-shadow(0 0 2vw rgba(255, 255, 255, 0.95))";
  const to = dark
    ? "brightness(1) drop-shadow(0 0 0 rgba(0, 0, 0, 0))"
    : "brightness(1) drop-shadow(0 0 0 rgba(255, 255, 255, 0))";
  stage.animate?.([{ filter: from }, { filter: to }], { duration: dark ? 1400 : 1000, easing: "ease-out" });

  const box = document.createElement("div");
  box.className = dark ? "dso-burst dso-dark" : "dso-burst";
  const glow = document.createElement("span");
  glow.className = "dso-burst-glow";
  box.append(glow);

  const colors = dark
    ? ["#000000", "#120a14", "#241a2a", "#3a3042"]
    : ["#ffffff", "#fff6c8", "#ffe2a8", "#dff3ff"];
  for (let i = 0; i < 36; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = w * (0.25 + Math.random() * 0.5);
    const p = document.createElement("span");
    p.className = "dso-particle";
    p.style.setProperty("--bx", `${Math.cos(angle) * dist}px`);
    p.style.setProperty("--by", `${Math.sin(angle) * dist}px`);
    p.style.setProperty("--bs", `${w * (0.012 + Math.random() * 0.02)}px`);
    p.style.setProperty("--bd", `${800 + Math.random() * 800}ms`);
    p.style.setProperty("--bc", colors[Math.floor(Math.random() * colors.length)]);
    box.append(p);
  }
  stage.append(box);
  setTimeout(() => box.remove(), 1900);
}

// points (in % of the image) the drops fall from, near the little mushroom's eyes
const DROP_SPOTS = [[44, 71], [55, 71], [50, 73], [40, 69], [59, 69], [47, 75], [53, 69], [36, 72]];

/** Shows or removes the drops depending on the level of the active image. */
function syncDrops() {
  if (!stage) return;
  const active = getVariants().find((v) => v.id === get("activeId"));
  const lvl = active ? slotNum(active.id) : -1;
  const want = Boolean(
    active && get("visible") && get("enabled") && get("dropsEffect") && get("effectsEnabled")
    && lvl >= Number(get("dropsFrom")) && lvl <= Number(get("dropsTo"))
  );

  let box = stage.querySelector(".dso-drops");
  if (!want) { box?.remove(); return; }

  // general intensity; while the trigger is waiting the drops are amplified
  const intensity = clamp(Number(get("dropsIntensity")) || 100, 25, 300) / 100;
  const boost = dropsAmplified ? 1.8 : 1;
  const key = `${lvl}|${intensity}|${boost}`;
  if (box?.dataset.key === key) return;

  const hadBox = Boolean(box);
  box?.remove();

  const baseCount = clamp(lvl, 3, 6);
  const count = clamp(Math.round(baseCount * intensity * boost), 1, DROP_SPOTS.length);
  const baseCycle = clamp(2800 - lvl * 250, 1300, 2600);
  const cycle = clamp(baseCycle / Math.sqrt(intensity * boost), 500, 4000);
  const size = 2.6 * clamp(intensity, 0.5, 2) * (dropsAmplified ? 1.3 : 1);

  box = document.createElement("div");
  box.className = "dso-drops";
  box.dataset.key = key;
  if (hadBox) box.dataset.instant = "1"; // if only the intensity is changing, skip the fade-in
  box.style.setProperty("--dso-drop-cycle", `${cycle}ms`);
  box.style.setProperty("--dso-drop-size", String(size));
  box.style.setProperty("--dso-drop-glow", String(0.5 * intensity * boost));
  for (let i = 0; i < count; i++) {
    const [x, y] = DROP_SPOTS[i];
    const d = document.createElement("span");
    d.className = "dso-drop";
    d.style.setProperty("--x", `${x}%`);
    d.style.setProperty("--y", `${y}%`);
    d.style.setProperty("--delay", `${Math.round((i * cycle) / count + Math.random() * 200)}ms`);
    box.append(d);
  }
  stage.append(box);
}

function onDropsChanged() {
  if (game.ready) syncDrops();
}

/* -------------------------------------------------------------------------- */
/*  GM actions                                                              */
/* -------------------------------------------------------------------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slotNum = (id) => Number(String(id).slice(1));
const slotLabel = (id) => SLOT_LABELS[slotNum(id)] ?? id;

/* ---- Build-up: the image grows toward the center of the screen and vibrates (all clients) ---- */

let pulsing = false;
let dropsAmplified = false; // the drops intensify while the trigger is waiting
let dropsTimer = null;

function startPulse() {
  if (!stage || pulsing) return;
  pulsing = true;
  stage.style.transition = "";
  stage.style.transform = "";
  stage.style.translate = "";

  // vector from the image center to the screen center, and the maximum scale
  const sr = stage.getBoundingClientRect();
  const dx = window.innerWidth / 2 - (sr.left + sr.width / 2);
  const dy = window.innerHeight / 2 - (sr.top + sr.height / 2);
  let s = (0.95 * window.innerWidth) / (sr.width || 1);
  if (sr.height) s = Math.min(s, (0.95 * window.innerHeight) / sr.height);
  s = clamp(s, 1.05, Number(get("pulseScale")) || 1.6);

  // the vibration grows with the level: light at the first ones, maximum near the end (SL = 0 ... 5)
  const lvl = slotNum(get("activeId"));
  const t = Number.isFinite(lvl) ? clamp(lvl / 5, 0, 1) : 0.5;
  const minK = clamp(Number(get("shakeMin")) || 0, 0, 100) / 100;
  const amp = (Number(get("shakeAmp")) || 0) * (minK + (1 - minK) * t);
  const cycle = (Number(get("shakeCycle")) || 300) * (1.5 - 0.5 * t); // slower at the first levels

  const travel = clamp(Number(get("pulseTravel")) || 0, 0, 100) / 100;
  stage.style.setProperty("--dso-dx", `${dx * travel}px`);
  stage.style.setProperty("--dso-dy", `${dy * travel}px`);
  stage.style.setProperty("--dso-s", String(s));
  stage.style.setProperty("--dso-approach", `${Number(get("pulseApproach")) || 4500}ms`);
  stage.style.setProperty("--dso-shake", `${amp}px`);
  stage.style.setProperty("--dso-shake-cycle", `${cycle}ms`);
  stage.classList.add("dso-pulsing");

  // when the image has almost arrived and the wait begins, the drops intensify
  clearTimeout(dropsTimer);
  dropsTimer = setTimeout(() => {
    dropsAmplified = true;
    syncDrops();
  }, (Number(get("pulseApproach")) || 4500) * 0.6);
}

function stopPulse() {
  if (!stage || !pulsing) return;
  pulsing = false;
  clearTimeout(dropsTimer);
  if (dropsAmplified) {
    dropsAmplified = false;
    syncDrops();
  }

  // smoothly return to the original size, starting from wherever the animation is
  const cs = getComputedStyle(stage);
  const t = cs.transform || "none";
  const tr = cs.translate || "none";
  stage.classList.remove("dso-pulsing");
  if (t === "none" && tr === "none") return;

  stage.style.transition = "none";
  stage.style.transform = t;
  stage.style.translate = tr;
  void stage.offsetWidth; // force a reflow

  const back = Number(get("pulseReturn")) || 1200;
  stage.style.transition = `transform ${back}ms ease-in-out, translate ${back}ms ease-in-out`;
  stage.style.transform = "none";
  stage.style.translate = "none";

  const done = () => {
    stage.style.transition = "";
    stage.style.transform = "";
    stage.style.translate = "";
  };
  stage.addEventListener("transitionend", (e) => {
    if (e.target === stage && e.propertyName === "transform") done();
  }, { once: true });
  setTimeout(done, back + 200);
}

function applyTrigger() {
  if (!game.ready) return;
  if (get("trigger") === "pulse") startPulse();
  else stopPulse();
}

/* ---- Trigger (GM only) ---- */

async function askOdds(fromId, toId) {
  const buttons = [1, 2, 3, 4, 5, 6].map((n) => ({ action: String(n), label: `${n} in 6` }));
  buttons.push({ action: "cancel", label: "Cancel" });
  const res = await foundry.applications.api.DialogV2.wait({
    window: { title: "Does the dungeon notice something?" },
    position: { width: 560 },
    content: `<p>Current state: <b>${slotLabel(fromId)}</b> → next: <b>${slotLabel(toId)}</b></p>
      <p>What are the odds (out of 6) that the alert level rises?</p>`,
    buttons,
    rejectClose: false
  });
  const n = Number(res);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : null;
}

async function runTrigger() {
  if (!game.user.isGM) return;
  if (get("trigger") === "pulse") return;

  const activeId = get("activeId");
  if (activeId === DEAD_ID) return ui.notifications.info("It's dead...");

  const list = getVariants();
  const current = list.find((v) => v.id === activeId);
  if (!current || !get("visible")) {
    return ui.notifications.warn("There is no active image to advance.");
  }
  const next = list
    .filter((v) => slotNum(v.id) > slotNum(current.id))
    .sort((a, b) => slotNum(a.id) - slotNum(b.id))[0];
  if (!next) return ui.notifications.warn("There is no next image configured.");

  // start the build-up (approach + vibration) on every client
  await game.settings.set(ID, "trigger", "pulse");
  try {
    const chance = await askOdds(current.id, next.id);
    if (!chance) return; // cancelled or dialog closed

    const roll = await new Roll("1d6").evaluate();
    const modes = CONST.DICE_ROLL_MODES ?? {};
    const rollMode = get("triggerPublic")
      ? (modes.PUBLIC ?? "publicroll")
      : (modes.PRIVATE ?? "gmroll");
    const msg = await roll.toMessage(
      { flavor: `Dungeon trigger: ${chance} in 6 (success on ${chance} or less)` },
      { rollMode }
    );
    try {
      if (msg?.id) await game.dice3d?.waitFor3DAnimationByMessageID?.(msg.id);
    } catch (e) { /* Dice So Nice not available */ }

    if (roll.total <= chance) {
      await game.settings.set(ID, "activeId", next.id);
      ui.notifications.info(`The dungeon grows more alert: ${slotLabel(next.id)}`);
      await sleep(Number(get("pulseHold")) || 0); // the image changes, then returns to its original size
    } else {
      ui.notifications.info("The dungeon noticed nothing.");
    }
  } catch (e) {
    console.error(`${ID} | error during the trigger`, e);
  } finally {
    await game.settings.set(ID, "trigger", "");
  }
}

function resolveVariant(ref) {
  const list = getVariants();
  if (typeof ref === "number") return list.find((v) => v.id === `v${ref}`);
  return list.find((v) => v.id === ref || v.label === ref);
}

async function setActive(ref) {
  if (!game.user.isGM) return;
  const v = resolveVariant(ref);
  if (!v) return ui.notifications.warn("Dungeon State Overlay: variant not found.");
  if (get("activeId") !== v.id) await game.settings.set(ID, "activeId", v.id);
  if (!get("visible")) await game.settings.set(ID, "visible", true);
}

async function setVisible(flag) {
  if (!game.user.isGM) return;
  await game.settings.set(ID, "visible", Boolean(flag));
}

async function toggleMini() {
  await game.settings.set(ID, "minimized", !get("minimized"));
}

async function resetAll() {
  if (!game.user.isGM) return;
  await game.settings.set(ID, "resetToken", String(Date.now()));
  ui.notifications.info("Overlay position reset for all clients.");
}

/** Restores every default: world settings, your own preferences and everyone's position. */
async function resetAllConfig() {
  if (!game.user.isGM) return;
  const defs = [...game.settings.settings.entries()]
    .filter(([k, d]) => d.namespace === ID || k.startsWith(`${ID}.`))
    .map(([k, d]) => ({ key: d.key ?? k.slice(ID.length + 1), default: d.default }));
  for (const d of defs) {
    if (d.key === "resetToken" || d.key === "lastReset") continue; // handled by resetAll()
    try {
      await game.settings.set(ID, d.key, d.default);
    } catch (e) {
      console.warn(`${ID} | could not reset ${d.key}`, e);
    }
  }
  await resetAll(); // position and size on every client
  ui.notifications.info("Overlay configuration reset.");
}

function openTools() {
  const existing = foundry.applications.instances.get("dso-tools");
  if (existing) {
    existing.render({ force: true });
    return existing;
  }
  const app = new OverlayTools();
  app.render({ force: true });
  return app;
}

/* -------------------------------------------------------------------------- */
/*  GM tools window                                                         */
/* -------------------------------------------------------------------------- */

class OverlayTools extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "dso-tools",
    tag: "div",
    classes: ["dso-tools"],
    window: {
      title: "Dungeon State Overlay",
      icon: "fa-solid fa-dungeon",
      resizable: false
    },
    position: { width: 320, height: "auto" }
  };

  async _renderHTML() {
    return `
      <div class="dso-tool-list">
        <button type="button" data-action="config"><i class="fa-solid fa-images"></i> Configure the 7 variants…</button>
        <button type="button" data-action="advanced"><i class="fa-solid fa-sliders"></i> Advanced settings…</button>
        <button type="button" data-action="test"><i class="fa-solid fa-burst"></i> Test the white burst (only for me)</button>
        <button type="button" data-action="test-dark"><i class="fa-solid fa-burst"></i> Test the dark burst (only for me)</button>
        <button type="button" data-action="reset-mine"><i class="fa-solid fa-arrows-to-dot"></i> Reset my position</button>
        <button type="button" data-action="reset-all"><i class="fa-solid fa-users-viewfinder"></i> Reset every client's position</button>
        <button type="button" data-action="reset-config"><i class="fa-solid fa-trash-arrow-up"></i> Reset all settings…</button>
      </div>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender() {
    const el = this.element;
    el.querySelector("[data-action=config]")?.addEventListener("click", () => new VariantsConfig().render({ force: true }));
    el.querySelector("[data-action=advanced]")?.addEventListener("click", () => new AdvancedConfig().render({ force: true }));
    el.querySelector("[data-action=test]")?.addEventListener("click", () => playBurst(true));
    el.querySelector("[data-action=test-dark]")?.addEventListener("click", () => playBurst(true, true));
    el.querySelector("[data-action=reset-mine]")?.addEventListener("click", () => resetMine());
    el.querySelector("[data-action=reset-all]")?.addEventListener("click", async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Reset positions" },
        content: "<p>Restore the overlay to its default position and size on every client? Players who are offline will see the change next time they log in.</p>",
        rejectClose: false
      });
      if (ok) await resetAll();
    });
    el.querySelector("[data-action=reset-config]")?.addEventListener("click", async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Reset all settings" },
        content: "<p>Restore <b>all</b> module settings (variants, timings, effects, appearance) to their defaults and reset every client's position?</p>"
          + "<p>Other players' personal preferences (for example \"Show the overlay\") are left untouched.</p>",
        rejectClose: false
      });
      if (ok) await resetAllConfig();
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Variants configuration window                                           */
/* -------------------------------------------------------------------------- */

class VariantsConfig extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "dso-config",
    tag: "div",
    classes: ["dso-config"],
    window: {
      title: "Overlay variants",
      icon: "fa-solid fa-images",
      resizable: false
    },
    position: { width: 580, height: "auto" }
  };

  async _renderHTML() {
    const list = getVariants();
    let rows = "";
    for (let i = 0; i < SLOTS; i++) {
      const slot = `v${i}`;
      const v = list.find((x) => x.id === slot);
      rows += `
        <div class="dso-row" data-slot="${slot}">
          <span class="dso-n">${SLOT_LABELS[i]}</span>
          <input class="dso-label" type="text" placeholder="Name (e.g. Calm)" value="${esc(v?.label)}">
          <input class="dso-src" type="text" placeholder="Image / video path" value="${esc(v?.src)}">
          <button type="button" class="dso-browse" title="Browse"><i class="fa-solid fa-folder-open"></i></button>
        </div>`;
    }
    return `
      <p class="dso-hint">Leave the path empty to skip a slot. Supported: PNG, animated WebP/GIF/APNG, WebM and MP4 (videos are muted and loop). The labels match the buttons: SL = sleep, 1-5 = alert levels, X = death. The trigger (TR) always advances to the next configured slot.</p>
      ${rows}
      <footer class="dso-footer">
        <button type="button" data-action="defaults"><i class="fa-solid fa-rotate-left"></i> Restore defaults</button>
        <button type="button" data-action="save"><i class="fa-solid fa-floppy-disk"></i> Save</button>
      </footer>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _onRender() {
    const el = this.element;

    el.querySelectorAll(".dso-browse").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = btn.closest(".dso-row").querySelector(".dso-src");
        const FP = foundry.applications.apps.FilePicker.implementation;
        new FP({
          type: "imagevideo",
          current: input.value,
          callback: (path) => { input.value = path; }
        }).render(true);
      });
    });

    el.querySelector("[data-action=defaults]")?.addEventListener("click", () => {
      el.querySelectorAll(".dso-row").forEach((row) => {
        const d = DEFAULT_VARIANTS.find((x) => x.id === row.dataset.slot);
        row.querySelector(".dso-label").value = d?.label ?? "";
        row.querySelector(".dso-src").value = d?.src ?? "";
      });
    });

    el.querySelector("[data-action=save]")?.addEventListener("click", async () => {
      const list = [];
      el.querySelectorAll(".dso-row").forEach((row, idx) => {
        const src = row.querySelector(".dso-src").value.trim();
        if (!src) return;
        const label = row.querySelector(".dso-label").value.trim() || `State ${SLOT_LABELS[idx]}`;
        list.push({ id: row.dataset.slot, label, src });
      });
      await game.settings.set(ID, "variants", JSON.stringify(list));
      ui.notifications.info("Overlay variants saved.");
      this.close();
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Advanced settings                                                       */
/* -------------------------------------------------------------------------- */

class AdvancedConfig extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "dso-advanced",
    tag: "div",
    classes: ["dso-advanced"],
    window: {
      title: "Overlay – advanced settings",
      icon: "fa-solid fa-sliders",
      resizable: false
    },
    position: { width: 600, height: "auto" }
  };

  _fieldHTML(f) {
    const v = get(f.key);
    let input;
    if (f.type === "range") {
      input = `<input type="range" name="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${esc(v)}"><output>${esc(v)}</output>`;
    } else if (f.type === "bool") {
      input = `<input type="checkbox" name="${f.key}" ${v ? "checked" : ""}>`;
    } else {
      const opts = f.options
        .map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? "selected" : ""}>${esc(o.label)}</option>`)
        .join("");
      input = `<select name="${f.key}">${opts}</select>`;
    }
    const hint = f.hint ? `<p class="dso-adv-hint">${esc(f.hint)}</p>` : "";
    return `<div class="dso-field"><label>${esc(f.label)}</label><div class="dso-input">${input}</div>${hint}</div>`;
  }

  async _renderHTML() {
    const sections = ADVANCED.map((sec) => `
      <fieldset class="dso-adv-section">
        <legend>${esc(sec.title)}</legend>
        ${sec.fields.map((f) => this._fieldHTML(f)).join("")}
      </fieldset>`).join("");
    return `
      <div class="dso-adv-body">${sections}</div>
      <footer class="dso-footer">
        <button type="button" data-action="defaults"><i class="fa-solid fa-rotate-left"></i> Restore defaults</button>
        <button type="button" data-action="save"><i class="fa-solid fa-floppy-disk"></i> Save</button>
      </footer>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
  }

  _readField(f) {
    const input = this.element.querySelector(`[name="${f.key}"]`);
    if (!input) return get(f.key);
    if (f.type === "bool") return input.checked;
    if (f.type === "range" || f.numeric) return Number(input.value);
    return input.value;
  }

  _onRender() {
    const el = this.element;

    el.querySelectorAll("input[type=range]").forEach((r) =>
      r.addEventListener("input", () => { r.nextElementSibling.textContent = r.value; }));

    // reset the fields to their defaults (applied when you press "Save")
    el.querySelector("[data-action=defaults]")?.addEventListener("click", () => {
      for (const f of ADVANCED_FIELDS) {
        const input = el.querySelector(`[name="${f.key}"]`);
        if (!input) continue;
        if (f.type === "bool") input.checked = Boolean(f.default);
        else input.value = String(f.default);
        if (f.type === "range") input.nextElementSibling.textContent = String(f.default);
      }
    });

    el.querySelector("[data-action=save]")?.addEventListener("click", async () => {
      for (const f of ADVANCED_FIELDS) {
        const val = this._readField(f);
        if (val !== get(f.key)) await game.settings.set(ID, f.key, val);
      }
      ui.notifications.info("Advanced settings saved.");
      this.close();
    });
  }
}

/* -------------------------------------------------------------------------- */
/*  Hook                                                                    */
/* -------------------------------------------------------------------------- */

Hooks.once("init", () => {
  const S = game.settings;

  // --- Shared state (world, hidden) ---
  S.register(ID, "variants", {
    scope: "world", config: false, type: String, default: JSON.stringify(DEFAULT_VARIANTS),
    onChange: () => { preload(); refresh(); }
  });
  S.register(ID, "activeId", { scope: "world", config: false, type: String, default: "v0", onChange: refresh });
  S.register(ID, "visible", { scope: "world", config: false, type: Boolean, default: true, onChange: refresh });
  S.register(ID, "resetToken", {
    scope: "world", config: false, type: String, default: "",
    onChange: () => { if (game.ready) applyResetIfNeeded(); }
  });
  // "pulse" while a trigger is in progress (shaking on the clients, dialog on the GM), otherwise ""
  S.register(ID, "trigger", {
    scope: "world", config: false, type: String, default: "",
    onChange: () => { applyTrigger(); renderControls(); }
  });

  // --- Defaults and appearance (world) ---
  S.register(ID, "defaultAnchor", {
    name: "Default position",
    hint: "Where the overlay appears until a client moves it, and after a reset.",
    scope: "world", config: true, type: String, default: "top-right", onChange: onLayoutSettingChanged,
    choices: {
      "top-left": "Top left", "top-center": "Top center", "top-right": "Top right",
      "center-left": "Center left", "center": "Center", "center-right": "Center right",
      "bottom-left": "Bottom left", "bottom-center": "Bottom center", "bottom-right": "Bottom right"
    }
  });
  S.register(ID, "defaultWidth", {
    name: "Default width (% of the screen)",
    scope: "world", config: true, type: Number, default: 20,
    range: { min: 5, max: 100, step: 1 }, onChange: onLayoutSettingChanged
  });
  S.register(ID, "opacity", {
    name: "Opacity", scope: "world", config: true, type: Number, default: 1,
    range: { min: 0.05, max: 1, step: 0.05 }, onChange: refresh
  });

  // --- Personal preferences (client) ---
  S.register(ID, "enabled", {
    name: "Show the overlay", hint: "Only affects you.",
    scope: "client", config: true, type: Boolean, default: true, onChange: refresh
  });
  S.register(ID, "locked", {
    name: "Lock position and size",
    hint: "While locked, clicks pass through the image to the map underneath.",
    scope: "client", config: true, type: Boolean, default: false, onChange: refresh
  });
  S.register(ID, "effectsEnabled", {
    name: "Show special effects",
    hint: "Burst and drops. Only affects you.",
    scope: "client", config: true, type: Boolean, default: true, onChange: onDropsChanged
  });
  S.register(ID, "side", {
    name: "Button side (GM only)", hint: "Which side of the image the SL, 1-5, X and TR buttons sit on.",
    scope: "client", config: true, type: String, default: "bottom", onChange: refresh,
    choices: { bottom: "Below", top: "Above", left: "Left", right: "Right" }
  });
  S.register(ID, "miniWidth", {
    name: "Width when minimized (px, GM only)",
    scope: "client", config: true, type: Number, default: 90,
    range: { min: 40, max: 240, step: 5 }, onChange: refresh
  });

  // --- Personal state (client, hidden) ---
  S.register(ID, "layout", {
    scope: "client", config: false, type: String, default: "", onChange: onLayoutSettingChanged
  });
  S.register(ID, "minimized", { scope: "client", config: false, type: Boolean, default: false, onChange: refresh });
  S.register(ID, "lastReset", { scope: "client", config: false, type: String, default: "" });

  // --- Advanced settings (world): hidden from the main list, edited from the submenu ---
  for (const f of ADVANCED_FIELDS) {
    const cfg = {
      scope: "world",
      config: false,
      default: f.default,
      type: f.type === "bool" ? Boolean : (f.type === "range" || f.numeric) ? Number : String
    };
    if (f.type === "range") cfg.range = { min: f.min, max: f.max, step: f.step };
    if (f.onChange) cfg.onChange = f.onChange;
    S.register(ID, f.key, cfg);
  }

  S.registerMenu(ID, "variantsMenu", {
    name: "Overlay variants",
    label: "Configure variants",
    hint: "Pick the images/animations the GM can switch between (slots SL, 1-5, X).",
    icon: "fa-solid fa-images",
    type: VariantsConfig,
    restricted: true
  });
  S.registerMenu(ID, "advancedMenu", {
    name: "Advanced settings",
    label: "Open",
    hint: "Fades, trigger animation, burst and drops.",
    icon: "fa-solid fa-sliders",
    type: AdvancedConfig,
    restricted: true
  });

  // Macro API: game.modules.get("dungeon-state-overlay").api.show(2)
  game.modules.get(ID).api = {
    show: setActive,            // number 0-6 (0 = SL, 6 = X), id ("v2") or name
    trigger: runTrigger,
    hide: () => setVisible(false),
    toggle: () => setVisible(!get("visible")),
    minimize: toggleMini,
    openTools,
    resetAll,
    resetMine,
    resetConfig: resetAllConfig,
    testBurst: (dark = false) => playBurst(true, Boolean(dark))
  };
});

Hooks.once("ready", async () => {
  await applyResetIfNeeded();
  layout = readLayout();
  preload();
  window.addEventListener("resize", applyPosition);

  // if the GM disconnected during a trigger, do not leave the shaking on
  if (game.user.isGM && get("trigger") === "pulse") await game.settings.set(ID, "trigger", "");

  refresh();
  applyTrigger();
});

// Button in the left toolbar (GM only)
Hooks.on("getSceneControlButtons", (controlsObj) => {
  if (!game.user?.isGM) return;
  try {
    const group = controlsObj.tokens ?? controlsObj.token ?? Object.values(controlsObj)[0];
    group.tools[`${ID}-tools`] = {
      name: `${ID}-tools`,
      title: "Dungeon State Overlay",
      icon: "fa-solid fa-dungeon",
      order: 99,
      button: true,
      onChange: () => openTools()
    };
  } catch (e) {
    console.warn(`${ID} | could not add the button to the scene controls`, e);
  }
});

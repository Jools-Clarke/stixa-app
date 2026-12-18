// The tutorial, on the demo study: a yellow box points at one feature at a time. First an observation with one
// instrument mode (its file, spectrum and retrieval), then one with several, then the whole study (plots, model,
// export), and last, importing your own data. Only doing what the box says moves on: everything else is blocked
// meanwhile. A banner at the top leaves it (keeping the demo study, or for a blank one), as does New study.
// Uses the page's globals (folders, views, tree, ACTIONS...).
const ONE_MODE = "HAT-P-18b", MANY_MODES = "HAT-P-11b";
const tourObs = name => folders.find(f => f.name === name);
const tourFile = () => tourObs(ONE_MODE)?.entries[0];
const treeRow = name => [...document.querySelectorAll("#explorer .wb-title")].find(t => t.textContent === name)?.closest(".wb-row");
const onScreen = e => e && e.getClientRects().length ? e : null;
const popViews = () => [...views.values()].filter(v => v.kind === "population");
const barButton = text => [...document.querySelectorAll(".panel-bar .seg button")].find(b => b.textContent === text && onScreen(b));
const action = act => document.querySelector(`#actions [data-act=${act}]`);
const oneModeViews = () => [...viewsOf(tourObs(ONE_MODE)), ...viewsOf(tourFile())].filter(v => v.kind !== "file");  // its file stays open
const specV = () => viewsOf(tourObs(MANY_MODES), "spectrum")[0], postV = () => viewsOf(tourObs(MANY_MODES), "posterior")[0];
// a view's whole tab: dockview's draggable wrapper round ours, where a real tab drag starts
const tabOf = id => { const t = tabEls.get(id); return t?.closest(".dv-tab") ?? t; };
// where a drag step's tab or file must land: a pane's edge strip, as dockview reads it (the outer 20% of its content;
// a bottom strip stops short of the side strips, which win)
const paneOf = v => v?.panel.group.element.querySelector(".dv-content-container")?.getBoundingClientRect();
const strip = (r, side) => r && (side === "right" ? { left: r.right - 0.2 * r.width, top: r.top, right: r.right, bottom: r.bottom }
  : { left: r.left + 0.2 * r.width, top: r.bottom - 0.2 * r.height, right: r.right - 0.2 * r.width, bottom: r.bottom });
const inside = (r, x, y) => r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const expanded = name => !!tree.findKey(keyOf(tourObs(name)))?.expanded;
const expander = name => treeRow(name)?.querySelector(".wb-expander");

const TOUR = [
  { text: "The left side panel shows all the observations that we have open. Each folder is one observation, with a planet's spectra and its system parameters inside. Open HAT-P-18b with its arrow.",
    target: () => expander(ONE_MODE), done: () => expanded(ONE_MODE) },
  { text: "This observation of HAT-P-18b has one instrument in it. Click the file to see its spectrum.",
    target: () => treeRow(tourFile()?.name), done: () => viewsOf(tourFile(), "spectrum").length > 0 },
  { text: "This pane shows the spectrum. Data can be loaded from a CSV or DAT file. To see the source file itself, click file.",
    target: () => barButton("file"), done: () => viewsOf(tourFile(), "file").length > 0 },
  { text: "The file contains columns for wavelength, transit depth, error and bin width, with R* and Mp in the header. Stixa performs retrievals live, so as soon as a file is opened or changed, the retrieval is queued. Click here to open the posterior for this spectrum.",
    target: () => barButton("posterior"), done: () => viewsOf(tourObs(ONE_MODE), "posterior").length > 0 },
  { text: "Tabs close with their x. Close HAT-P-18b's spectrum and posterior.",
    target: () => tabOf(oneModeViews()[0]?.id), closes: true, done: () => !oneModeViews().length },
  { text: "Ok, let's look at a different planet. HAT-P-11b was observed in four instruments. Open it with its arrow.",
    target: () => expander(MANY_MODES), done: () => expanded(MANY_MODES) },
  { text: "Inside this folder, there are four files, one for each instrument. Click the folder itself to see the full observation.",
    target: () => treeRow(MANY_MODES)?.querySelector(".wb-title"), done: () => !!specV() },
  { text: "Clicking once in the explorer opens a preview, which disappears as soon as we open another tab. Double clicking opens a pinned tab to keep the tab open. The pin icon toggles between pinned and not pinned tabs. Pin this tab to keep it.",
    target: () => tabOf(specV()?.id), done: () => specV() && !specV().temporary },
  { text: "Ok, now let's open the posterior for this observation. This is one retrieval, performed across all four instruments.",
    target: () => barButton("posterior"), done: () => !!postV() },
  { text: "We can position panes however we like. Drag the spectra's tab onto the highlighted strip at the right of this pane, to see both side by side.",
    target: () => tabOf(specV()?.id), drop: () => strip(paneOf(postV()), "right"), done: () => specV() && postV() && specV().panel.group !== postV().panel.group },
  { text: "Each observation is retrieved on its own. We can then use this data to look for trends in a population. Click the plot tool to make a new blank population plot.",
    target: () => action("plot"), done: () => popViews().length > 0 },
  { text: "Choose a variable for each axis. Leave one dropdown as none for a histogram over the population, or select two to see a joint distribution.",
    target: () => popViews().at(-1)?.element.querySelector(".bar-controls"),
    done: () => popViews().some(v => v.an.x !== NONE && v.an.y !== NONE) },
  { text: "Drag the plot's tab onto the highlighted strip at the bottom of the spectra's pane so we can see it better.",
    target: () => tabOf(popViews().at(-1)?.id), drop: () => strip(paneOf(specV()), "bottom"),
    done: () => { const p = popViews().at(-1), sp = specV(); if (!p || !sp || p.panel.group === sp.panel.group) return false;
      const a = p.panel.group.element.getBoundingClientRect(), b = sp.panel.group.element.getBoundingClientRect();
      return a.top >= b.bottom - 4 && Math.abs(a.left - b.left) < 20; } },
  { text: "The model pane lets you choose which network is performing the retrievals. Open it.",
    target: () => action("model"), done: () => $("model-pane").open },
  { text: "Choose a different model, let's go with seed 2.",
    target: () => $("models").children[1], done: () => chosenModel !== loadedModel },
  { text: "Clicking done loads the new model, and re-computes every retrieval in the study.",
    target: () => $("model-pane").querySelector(".buttons button"), done: () => !$("model-pane").open },
  { text: "The status bar shows the new model loading, then the retrievals running, one observation at a time. This happens locally on your CPU, so no observation data leaves your machine.",
    target: () => $("status-left"),
    done: () => model.ready && !pending && Date.now() - tourEntered > 2500 },  // moves on once they finish (and after a moment)
  { text: "Export saves the study. Open it.",
    target: () => action("export"), done: () => $("export-pane").open },
  { text: "You can select what you wish to save, and then export. Hit cancel for now if you don't want to save this data.",
    target: () => $("export-pane").querySelector(".buttons .primary"), allow: () => $("export-pane"), done: () => !$("export-pane").open },
  { text: "That's the tour. To bring in data of your own use Import (.csv or .dat), or drop the files on the explorer.",
    target: () => action("import"), done: () => false },  // ends on the click itself (below), which goes on to open the file picker
];

let tourStep = -1, tourFrame = 0, tourEntered = 0;

function startTour() {
  if (!tourObs(ONE_MODE) || !tourObs(MANY_MODES)) return;  // the demo study didn't load
  ACTIONS["close-tabs"](); ACTIONS.collapse();
  $("tour-banner").hidden = $("tour").hidden = false;
  tourGo(0);
  tourFrame = requestAnimationFrame(tourTick);
}
function endTour() {
  cancelAnimationFrame(tourFrame);
  tourStep = -1;
  $("tour-banner").hidden = $("tour").hidden = true;
  localStorage.setItem("stixa-tour-done", "1");
}
function tourGo(i) {
  tourStep = i; tourEntered = Date.now();
  const s = TOUR[i];
  $("tour-text").textContent = s.text;
  $("tour-count").textContent = `step ${i + 1} of ${TOUR.length}`;
  $("tour-exits").hidden = i < TOUR.length - 1;
}
// every frame: move on when the step gets done (the last one ends the tutorial), and keep the box on its target
function tourTick() {
  tourFrame = requestAnimationFrame(tourTick);
  // over an open dialog (Model, Export), the tutorial goes inside it: everything outside a modal dialog sits under it, and takes no clicks
  const host = document.querySelector("dialog[open]") ?? document.body;
  if ($("tour").parentNode !== host) host.append($("tour"));
  if (TOUR[tourStep].done()) { if (tourStep === TOUR.length - 1) return endTour(); tourGo(tourStep + 1); }
  tourPlace(onScreen(TOUR[tourStep].target()));
  const z = TOUR[tourStep].drop?.(), dz = $("tour-drop");
  dz.hidden = !z;
  if (z) Object.assign(dz.style, { left: z.left + "px", top: z.top + "px", width: z.right - z.left + "px", height: z.bottom - z.top + "px" });
}

// what the box should not cover: the open tab's content (a plot, or a file's text: only as far as its lines go)
function tourContent() {
  const d = document.querySelector("dialog[open]");
  if (d) return d.getBoundingClientRect();
  const c = views.get(dock.activePanel?.id)?.element.querySelector(".plot img:not([hidden]), pre.raw");
  if (!c || c.tagName !== "PRE") return c?.getBoundingClientRect();
  const range = document.createRange(); range.selectNodeContents(c); return range.getBoundingClientRect();
}
const overlap = (a, b) => !a || !b ? 0 : Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

// the box beside its target, wherever it covers least of the tab's content (never the target, never the banner);
// a black frame round the target, a yellow wedge between them
function tourPlace(t) {
  const box = $("tour-box"), hl = $("tour-hl"), wedge = $("tour-wedge"), bw = box.offsetWidth, bh = box.offsetHeight, W = innerWidth, H = innerHeight, gap = 70;
  const top = $("tour-banner").getBoundingClientRect().bottom + 10, bottom = H - bh - 10, far = W - bw - 10;
  hl.hidden = !t;
  if (!t) { box.style.left = (W - bw) / 2 + "px"; box.style.top = (H - bh) / 2 + "px"; wedge.setAttribute("points", ""); return; }
  const r = t.getBoundingClientRect(), content = tourContent();
  Object.assign(hl.style, { left: r.left - 4 + "px", top: r.top - 4 + "px", width: r.width + 8 + "px", height: r.height + 8 + "px" });
  const cx = r.left + r.width / 2 - bw / 2, rect = ([x, y]) => ({ left: x, top: y, right: x + bw, bottom: y + bh });
  const bar = $("titlebar").getBoundingClientRect();  // the toolbar stays in sight too
  // spots to the target's left or right (the wedge joins the box's side), least covered wins, then the one nearest the
  // window's middle; a target too wide for the box beside it gets it anywhere
  const ys = [r.top - 40, r.bottom + gap, r.top - gap - bh, (H - bh) / 2, bar.bottom + 20, bottom].map(y => Math.max(top, Math.min(y, bottom)));
  const beside = [r.right + gap, (W - bw) / 2, far, r.left - gap - bw, 10].filter(x => x >= 10 && x <= far && (x >= r.right + 20 || x + bw <= r.left - 20));
  const xs = beside.length ? beside : [cx, (W - bw) / 2, 10, far].map(x => Math.max(10, Math.min(x, far)));
  const spots = xs.flatMap(x => ys.map(y => [x, y]));
  const zone = TOUR[tourStep].drop?.();
  const cost = p => { const b = rect(p); return overlap(b, content) + 20 * overlap(b, bar) + 20 * overlap(b, zone) + 1e6 * overlap(b, r) + 30 * Math.hypot(p[0] - (W - bw) / 2, p[1] - (H - bh) / 2); };
  const [x, y] = spots.reduce((a, p) => cost(p) < cost(a) ? p : a);
  const b = rect([x, y]), right = b.left + bw / 2 >= r.left + r.width / 2, ex = right ? r.right : r.left, bx = right ? b.left : b.right;
  const pts = [[ex, r.top], [ex, r.bottom], [bx, b.bottom], [bx, b.top]];
  box.style.left = x + "px"; box.style.top = y + "px";
  wedge.setAttribute("points", pts.map(p => p.join(",")).join(" "));
}

// the exits: in the banner, and in the box on the last step
for (const b of document.querySelectorAll(".tour-stay")) b.onclick = () => { endTour(); ACTIONS.new(false); loadDemo(); };  // the demo study as it opens by default, wherever the tour got to
for (const b of document.querySelectorAll(".tour-blank")) b.onclick = () => { endTour(); ACTIONS.new(false); };
// New study, from anywhere, during the tutorial: leave it for a blank study, without the "clear this study?" question
document.addEventListener("click", e => {
  const b = e.target.closest("button[data-act=new]");
  if (tourStep < 0 || !b) return;
  e.stopImmediatePropagation(); b.closest("details")?.removeAttribute("open");
  endTour(); ACTIONS.new(false);
}, true);
// Help > Tutorial: on the demo study, in place of this one (after asking, if it has anything in it)
ACTIONS.tour = async () => { ACTIONS.new(); if (folders.length) return; await loadDemo(); startTour(); };

// the guard: while the tutorial runs, only the step's target (or what it allows), the box, the banner and New study take
// clicks, keys and drags; a drag started there may drop anywhere (a tab onto a pane, a file from the explorer)
let tourDrag = false;
// a highlighted tab's \u00d7 works only on the step about closing tabs: closing what a step points at would leave it stuck
const tourAllowed = t => (TOUR[tourStep].closes || !t.closest?.(".tab button[title=Close]")) && [$("tour-banner"), $("tour-box"), ...document.querySelectorAll("button[data-act=new]"),
  onScreen(TOUR[tourStep].allow?.() ?? TOUR[tourStep].target())].some(a => a?.contains(t));
for (const type of ["pointerdown", "mousedown", "mouseup", "click", "auxclick", "dblclick", "contextmenu", "keydown", "dragstart", "touchstart"])
  document.addEventListener(type, e => {
    if (tourStep < 0) return;
    // right and middle clicks never: a right-click menu could remove the file a step points at
    if (type !== "contextmenu" && !(e.button > 0) && tourAllowed(e.target)) { if (type === "dragstart") { tourDrag = true; $("tour").classList.add("dragging"); } return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
// files from the computer, or a drag not from the target: nowhere to land; the target's drag: only in its step's zone
// (no preventDefault there: the drop is refused, and dockview never sees the pane under the cursor)
for (const type of ["dragenter", "dragover", "drop"])
  document.addEventListener(type, e => {
    if (tourStep < 0) return;
    if (!tourDrag) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const z = TOUR[tourStep].drop?.();
    if (z && !inside(z, e.clientX, e.clientY)) { if (type === "drop") e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
document.addEventListener("dragend", () => { tourDrag = false; $("tour").classList.remove("dragging"); }, true);
document.addEventListener("cancel", e => { if (tourStep >= 0) e.preventDefault(); }, true);  // Esc doesn't close Model or Export mid-step
document.addEventListener("click", e => { if (tourStep === TOUR.length - 1 && e.target.closest("[data-act=import]")) endTour(); }, true);

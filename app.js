import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged,
  setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

/* ------------------------------------------------------------------ constants */
export const OWNER_EMAILS = (firebaseConfig.owners || []).map((e) => e.toLowerCase());
const STATUSES = [
  ["idea", "Idea"], ["planning", "Planning"], ["dev", "In Development"], ["testing", "Testing"],
  ["deployed", "Deployed"], ["completed", "Completed"], ["paused", "Paused"], ["archived", "Archived"]
];
const STATUS_LABEL = Object.fromEntries(STATUSES);
const CATEGORIES = [
  "Android Applications", "Web Applications", "AI & Automation", "Trading & Finance",
  "Productivity Tools", "Content Creation", "Experiments & Research", "Other Projects"
];
const PRIORITIES = ["High", "Medium", "Low", "Not specified"];
const NAV = [
  ["overview", "Overview", "grid"],
  ["projects", "All Projects", "layers"],
  ["active", "Active Projects", "bolt"],
  ["categories", "Categories", "tag"],
  ["tasks", "Tasks & Roadmap", "check"],
  ["timeline", "Activity Timeline", "clock"],
  ["assistant", "AI Assistant", "spark"],
  ["settings", "Settings", "sliders"]
];
const ACTIVE_STATUSES = ["dev", "testing", "deployed"];
const STALE_DAYS = 14;

/* ------------------------------------------------------------------ state */
const S = {
  user: null, projects: [], meta: {}, route: "overview", param: null,
  ready: false, saving: {}, saveTimers: {}, lastSaved: null, search: "", filter: "all", cat: "all", sort: "updated",
  assistantLog: []
};

/* ------------------------------------------------------------------ firebase */
let app, auth, db;
try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  setPersistence(auth, browserLocalPersistence).catch(() => {});
} catch (e) {
  gateError("Firebase is not configured yet: " + e.message);
}

/* ------------------------------------------------------------------ helpers */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u064B-\u0652]/g, "").replace(/[^a-z0-9\u0600-\u06FF]+/g, " ").trim();
const nowIso = () => new Date().toISOString();
const dayMs = 86400000;

function daysAgo(iso) {
  if (!iso) return 999;
  const t = Date.parse(iso);
  if (isNaN(t)) return 999;
  return Math.floor((Date.now() - t) / dayMs);
}
function fmtDate(iso) {
  if (!iso) return "Not specified";
  const d = new Date(iso);
  if (isNaN(d)) return "Not specified";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function relTime(iso) {
  const d = daysAgo(iso);
  if (d === 999) return "Not specified";
  if (d <= 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d < 30) return d + "d ago";
  if (d < 365) return Math.round(d / 30) + "mo ago";
  return Math.round(d / 365) + "y ago";
}
function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .3s"; }, 3600);
  setTimeout(() => el.remove(), 4000);
}
function openModal(html, onMount) {
  $("#modal-card").innerHTML = html;
  $("#modal").hidden = false;
  if (onMount) onMount($("#modal-card"));
}
function closeModal() { $("#modal").hidden = true; $("#modal-card").innerHTML = ""; }
function download(name, text, type = "application/json") {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/* ------------------------------------------------------------------ icons */
const ICONS = {
  grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  layers: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="M3 13l9 5 9-5"/>',
  bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z"/>',
  tag: '<path d="M20.6 12.6 12 21l-9-9 8.4-8.4H20v9Z"/><circle cx="16.5" cy="7.5" r="1.2"/>',
  check: '<path d="M4 5h16v14H4z"/><path d="M8 12l3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  spark: '<path d="M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  ext: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  repo: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6L4 12Z"/>',
  down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  up: '<path d="M12 20V9M7 13l5-5 5 5M5 4h14"/>'
};
const icon = (n, cls = "") => '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[n] || "") + '</svg>';

/* ------------------------------------------------------------------ auth */
function gateError(msg) {
  const el = $("#gate-err");
  if (!el) return;
  el.hidden = !msg;
  el.textContent = msg || "";
}
$("#signin").addEventListener("click", async () => {
  gateError("");
  const btn = $("#signin");
  btn.disabled = true; btn.textContent = "Signing in…";
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  if (new URLSearchParams(location.search).get("signin") === "redirect") {
    try { await signInWithRedirect(auth, provider); return; } catch (e) { gateError("Sign-in failed: " + (e.code || e.message)); }
  }
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = e.code || "";
    if (/popup-blocked|operation-not-supported|web-storage-unsupported/.test(code)) {
      try { await signInWithRedirect(auth, provider); return; } catch (e2) { gateError("Sign-in failed: " + (e2.code || e2.message)); }
    } else {
      gateError("Sign-in failed: " + (code || e.message) + ". If the popup was blocked, allow popups for this site and try again.");
    }
  } finally {
    btn.disabled = false; btn.textContent = "Sign in with Google";
  }
});

getRedirectResult(auth).catch((e) => gateError("Sign-in failed: " + ((e && e.code) || (e && e.message))));
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    S.user = null; S.ready = false;
    $("#app").hidden = true; $("#gate").hidden = false;
    return;
  }
  const email = (user.email || "").toLowerCase();
  if (OWNER_EMAILS.length && !OWNER_EMAILS.includes(email)) {
    await signOut(auth);
    gateError("This hub belongs to " + OWNER_EMAILS.join(", ") + ". You signed in as " + email + ".");
    return;
  }
  S.user = user;
  $("#gate").hidden = true;
  $("#app").hidden = false;
  try {
    await boot();
  } catch (e) {
    const code = (e && (e.code || "")) + " " + (e && (e.message || ""));
    if (/permission|insufficient/i.test(code)) {
      await signOut(auth);
      gateError("This Google account (" + (user.email || "unknown") + ") does not own this hub. Sign in with the owner account.");
      return;
    }
    toast("Could not load your projects: " + (e.message || e), "err");
    $("#view").innerHTML = '<div class="empty"><b>Could not load data</b>' + esc(e.message || String(e)) + '<br><br><button class="btn" onclick="location.reload()">Reload</button></div>';
  }
});

/* ------------------------------------------------------------------ data */
function blankProject(name) {
  return {
    id: uid(), name: name || "New project", nameAr: "", category: "Other Projects",
    status: "idea", priority: "Medium", description: "", stack: [], repo: "", deployUrl: "",
    docs: "", notes: "", bugs: "", future: [], conversations: [],
    decisions: [], tasks: [], timeline: [], sources: [], statusBasis: "",
    createdAt: nowIso(), updatedAt: nowIso(), lastActivity: nowIso()
  };
}
function normalizeProject(raw) {
  const p = Object.assign(blankProject(), raw || {});
  p.stack = Array.isArray(p.stack) ? p.stack : [];
  p.future = Array.isArray(p.future) ? p.future : [];
  p.conversations = Array.isArray(p.conversations) ? p.conversations : [];
  p.decisions = Array.isArray(p.decisions) ? p.decisions : [];
  p.tasks = Array.isArray(p.tasks) ? p.tasks : [];
  p.timeline = Array.isArray(p.timeline) ? p.timeline : [];
  p.sources = Array.isArray(p.sources) ? p.sources : [];
  p.id = p.id || uid();
  return p;
}
async function boot() {
  const snap = await getDocs(collection(db, "projects"));
  S.projects = snap.docs.map((d) => normalizeProject(Object.assign({ id: d.id }, d.data())));
  try {
    const m = await getDoc(doc(db, "meta", "app"));
    S.meta = m.exists() ? m.data() : {};
  } catch (e) { S.meta = {}; }
  await drainSyncInbox();
  S.ready = true;
  render();
}
async function drainSyncInbox() {
  let snap;
  try { snap = await getDocs(collection(db, "syncInbox")); } catch (e) { return 0; }
  if (snap.empty) return 0;
  let changed = 0;
  for (const d of snap.docs) {
    const payload = d.data() || {};
    const incoming = Array.isArray(payload.projects) ? payload.projects : [];
    for (const raw of incoming) {
      const merged = mergeProject(normalizeProject(raw));
      if (merged) changed++;
    }
    if (payload.meta) {
      S.meta = Object.assign({}, S.meta, payload.meta, { lastSync: payload.at || nowIso() });
      try { await setDoc(doc(db, "meta", "app"), S.meta, { merge: true }); } catch (e) {}
    }
    try { await deleteDoc(doc(db, "syncInbox", d.id)); } catch (e) {}
  }
  if (changed) toast("Synced " + changed + " project record" + (changed === 1 ? "" : "s") + " from memory.", "info");
  return changed;
}
function findProject(rec) {
  const byId = S.projects.find((p) => p.id === rec.id);
  if (byId) return byId;
  const n = norm(rec.name);
  return S.projects.find((p) => norm(p.name) === n || (p.nameAr && rec.nameAr && norm(p.nameAr) === norm(p.nameAr)));
}
function mergeProject(rec) {
  const existing = findProject(rec);
  if (!existing) { S.projects.push(rec); save(rec.id, true); return rec; }
  const fill = (k) => {
    const cur = existing[k];
    const empty = cur == null || cur === "" || (Array.isArray(cur) && cur.length === 0);
    if (empty && rec[k] != null && rec[k] !== "" && !(Array.isArray(rec[k]) && !rec[k].length)) existing[k] = rec[k];
  };
  ["nameAr", "category", "status", "priority", "description", "repo", "deployUrl", "docs", "notes", "bugs", "statusBasis"].forEach(fill);
  ["stack", "future", "conversations", "sources"].forEach((k) => {
    if (Array.isArray(rec[k]) && rec[k].length) {
      const seen = new Set((existing[k] || []).map((x) => (typeof x === "string" ? x : JSON.stringify(x))));
      rec[k].forEach((x) => { const key = typeof x === "string" ? x : JSON.stringify(x); if (!seen.has(key)) { existing[k].push(x); seen.add(key); } });
    }
  });
  ["decisions", "tasks", "timeline"].forEach((k) => {
    const have = new Set((existing[k] || []).map((x) => x.id || norm(x.title || x.text || "")));
    (rec[k] || []).forEach((x) => {
      const key = x.id || norm(x.title || x.text || "");
      if (!have.has(key)) { existing[k].push(x); have.add(key); }
    });
  });
  existing.lastActivity = rec.lastActivity || existing.lastActivity;
  existing.updatedAt = nowIso();
  save(existing.id, true);
  return existing;
}
function scheduleSave(id, delay = 700) {
  clearTimeout(S.saveTimers[id]);
  S.saveTimers[id] = setTimeout(() => save(id), delay);
}
async function save(id, silent = false) {
  const p = S.projects.find((x) => x.id === id);
  if (!p) return;
  S.saving[id] = true;
  if (!silent) paintSaveState();
  try {
    const data = JSON.parse(JSON.stringify(p));
    await setDoc(doc(db, "projects", id), data, { merge: true });
    S.lastSaved = new Date();
    delete S.saving[id];
    if (!silent) paintSaveState();
  } catch (e) {
    delete S.saving[id];
    S.lastSaved = "error";
    if (!silent) paintSaveState();
    toast("Save failed: " + (e.code || e.message) + ". Your change is still on screen; it will retry when you edit again.", "err");
  }
}
function paintSaveState() {
  const el = $("#save-state");
  if (!el) return;
  const busy = Object.keys(S.saving).length > 0;
  if (busy) { el.className = "saved"; el.innerHTML = "Saving…"; return; }
  if (S.lastSaved === "error") { el.className = "saved err"; el.innerHTML = "Save failed"; return; }
  if (S.lastSaved instanceof Date) {
    el.className = "saved ok";
    el.innerHTML = '<span class="dot"></span> Saved ' + S.lastSaved.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  } else { el.className = "saved"; el.innerHTML = "All changes save automatically"; }
}
function touch(p, timelineEntry) {
  p.updatedAt = nowIso();
  p.lastActivity = nowIso();
  if (timelineEntry) {
    p.timeline.unshift(Object.assign({ id: uid(), date: nowIso(), kind: "update" }, timelineEntry));
    if (p.timeline.length > 200) p.timeline.length = 200;
  }
  scheduleSave(p.id);
}

/* ------------------------------------------------------------------ chrome */
function counts() {
  const c = { total: S.projects.length, active: 0, dev: 0, paused: 0, stale: 0, deployed: 0, testing: 0, completed: 0, idea: 0, planning: 0, archived: 0 };
  for (const p of S.projects) {
    if (ACTIVE_STATUSES.includes(p.status)) c.active++;
    if (c[p.status] != null) c[p.status]++;
    if (p.status !== "archived" && daysAgo(p.lastActivity || p.updatedAt) >= STALE_DAYS) c.stale++;
  }
  return c;
}
function pill(status) {
  const s = STATUS_LABEL[status] ? status : "idea";
  return '<span class="pill ' + s + '">' + esc(STATUS_LABEL[s]) + "</span>";
}
function renderSidebar() {
  const c = counts();
  const badge = { projects: c.total, active: c.active };
  const items = NAV.map(([key, label, ic]) => {
    const on = S.route === key || (key === "projects" && S.route === "project") ? " active" : "";
    const n = badge[key] ? '<span class="count">' + badge[key] + "</span>" : "";
    return '<a class="nav-item' + on + '" href="#/' + key + '">' + icon(ic) + "<span>" + label + "</span>" + n + "</a>";
  }).join("");
  $("#sidebar").innerHTML =
    '<div class="brand"><div class="logo">' + icon("layers") + '</div><div class="brand-txt"><b>Instinct</b><span>Project Hub</span></div></div>' +
    '<div class="nav-label">Workspace</div>' + items +
    '<div class="side-foot">' +
      '<div class="sync-card"><div class="sync-row"><span class="dot"></span><b>Synced</b> ' + esc(S.meta.lastSync ? relTime(S.meta.lastSync) : "not yet") + '</div>' +
      '<div class="next">' + esc(S.meta.syncNote || "Memory sync runs on a schedule") + "</div></div>" +
      '<div class="user"><div class="avatar">' + esc((S.user && S.user.displayName ? S.user.displayName : "You").slice(0, 2).toUpperCase()) + "</div>" +
      '<div class="user-meta"><b>' + esc(S.user && S.user.displayName ? S.user.displayName.split(" ")[0] : "You") + "</b><span>" + esc(S.user ? S.user.email : "") + "</span></div></div>" +
    "</div>";
}
function renderTopbar(title, sub) {
  $("#topbar").innerHTML =
    '<div class="mob-menu" data-act="nav-toggle">' + icon("grid") + "</div>" +
    '<div class="page-title"><h1>' + esc(title) + "</h1><span>" + esc(sub) + "</span></div>" +
    '<div class="top-actions"><div class="search" data-act="focus-search">' + icon("search") + "<span>Search projects, decisions, tasks</span></div>" +
    '<span id="save-state" class="saved">All changes save automatically</span>' +
    '<button class="btn btn-primary" data-act="new-project">' + icon("plus") + "New project</button></div>";
  paintSaveState();
}
function route() {
  const h = (location.hash || "#/overview").replace(/^#\/?/, "");
  const [r, param] = h.split("/");
  S.route = r || "overview";
  S.param = param || null;
}
function render() {
  if (!S.ready) return;
  route();
  renderSidebar();
  const c = counts();
  const sub = c.total + " projects · " + (S.meta.lastSync ? "synced " + relTime(S.meta.lastSync) : "no sync yet");
  let title = "Overview";
  const views = {
    overview: () => { title = "Overview"; return viewOverview(); },
    projects: () => { title = "All Projects"; return viewProjects(); },
    active: () => { title = "Active Projects"; return viewProjects("active"); },
    categories: () => { title = "Categories"; return viewCategories(); },
    tasks: () => { title = "Tasks & Roadmap"; return viewTasks(); },
    timeline: () => { title = "Activity Timeline"; return viewTimeline(); },
    assistant: () => { title = "AI Assistant"; return viewAssistant(); },
    settings: () => { title = "Settings"; return viewSettings(); },
    project: () => {
      const p = S.projects.find((x) => x.id === S.param);
      title = p ? p.name : "Project";
      return p ? viewProject(p) : '<div class="empty"><b>Project not found</b>It may have been deleted.<br><br><a class="btn" href="#/projects">Back to all projects</a></div>';
    }
  };
  const html = (views[S.route] || views.overview)();
  const cur = S.projects.find((x) => x.id === S.param) || {};
  renderTopbar(title, S.route === "project" ? (cur.category || "") + " · " + (STATUS_LABEL[cur.status] || "") : sub);
  $("#view").innerHTML = html;
  if (S.route === "assistant") { const i = $("#ask"); if (i) i.focus(); }
}

/* ------------------------------------------------------------------ views */
function statCard(label, num, meta) {
  return '<div class="stat"><div class="stat-label">' + esc(label) + '</div><div class="stat-num">' + num + '</div><div class="stat-meta">' + esc(meta) + "</div></div>";
}
function donut(c) {
  const segs = [["deployed", c.deployed, "#34D399"], ["dev", c.dev, "#5AA9FF"], ["paused", c.paused, "#F0B64A"], ["testing", c.testing, "#C08BFF"], ["idea", c.idea + c.planning, "#8B93A7"], ["archived", c.archived, "#6B7280"]];
  const total = segs.reduce((a, s) => a + s[1], 0) || 1;
  const r = 54, circ = 2 * Math.PI * r;
  let off = 0, parts = "";
  segs.forEach(([k, n, col]) => {
    if (!n) return;
    const len = (circ * n) / total;
    const dash = Math.max(len - 2.5, 0.1);
    parts += '<circle cx="70" cy="70" r="' + r + '" fill="none" stroke="' + col + '" stroke-width="15" stroke-dasharray="' + dash.toFixed(2) + " " + (circ - dash).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" stroke-linecap="round"/>';
    off += len;
  });
  const legend = segs.map(([k, n, col]) => '<div class="legend-row"><span class="sw" style="background:' + col + '"></span>' + (k === "idea" ? "Idea + Planning" : STATUS_LABEL[k]) + "<b>" + n + "</b></div>").join("");
  return '<div class="donut-wrap"><div class="donut"><svg width="140" height="140" viewBox="0 0 140 140" style="transform:rotate(-90deg)">' + parts + '</svg><div class="donut-center"><div><b>' + total + "</b><span>projects</span></div></div></div>" +
    '<div class="legend">' + legend + "</div></div>";
}
function activityBars() {
  const days = [];
  for (let i = 13; i >= 0; i--) days.push(new Date(Date.now() - i * dayMs));
  const countsByDay = days.map((d) => {
    const key = d.toISOString().slice(0, 10);
    let n = 0;
    S.projects.forEach((p) => p.timeline.forEach((t) => { if ((t.date || "").slice(0, 10) === key) n++; }));
    return n;
  });
  const max = Math.max(1, ...countsByDay);
  const bars = days.map((d, i) => {
    const h = Math.round((countsByDay[i] / max) * 88);
    const cls = i === days.length - 1 ? "bar now" : "bar";
    return '<div class="bar-col"><div class="' + cls + '" style="height:' + Math.max(h, 2) + 'px" title="' + countsByDay[i] + ' updates"></div><div class="bar-x">' + d.getDate() + "</div></div>";
  }).join("");
  const total = countsByDay.reduce((a, b) => a + b, 0);
  return '<div class="bars">' + bars + '</div><div class="divider" style="margin-top:14px"></div><div class="stat-meta" style="margin-top:10px"><span class="up">' + total + " updates</span> logged in the last 14 days</div>";
}
function viewOverview() {
  const c = counts();
  const stats = statCard("Total projects", c.total, S.projects.length + " records in Firestore") +
    statCard("Active", c.active, "deployed, testing, in development") +
    statCard("In development", c.dev, "status: In Development") +
    statCard("Paused", c.paused, "waiting on you or on hold") +
    statCard("Stale " + STALE_DAYS + "+ days", c.stale, "no activity in " + STALE_DAYS + " days");
  const recent = S.projects.slice().sort((a, b) => Date.parse(b.lastActivity || b.updatedAt || 0) - Date.parse(a.lastActivity || a.updatedAt || 0)).slice(0, 6);
  const recentRows = recent.length ? recent.map((p) => '<div class="row recent row-hover" data-act="open" data-id="' + p.id + '"><div class="r-ico">' + esc(p.name.slice(0, 1).toUpperCase()) + "</div>" +
    '<div><div class="r-name">' + esc(p.name) + '</div><div class="r-sub">' + esc((p.nameAr ? p.nameAr + " · " : "") + p.category + (p.stack.length ? " · " + p.stack.slice(0, 3).join(", ") : "")) + "</div></div>" +
    pill(p.status) + '<div class="r-time">' + esc(relTime(p.lastActivity || p.updatedAt)) + "</div></div>").join("")
    : '<div class="empty"><b>No projects yet</b>Add one, or run a sync to pull them from memory.</div>';
  const stale = S.projects.filter((p) => p.status !== "archived" && daysAgo(p.lastActivity || p.updatedAt) >= STALE_DAYS)
    .sort((a, b) => daysAgo(b.lastActivity || b.updatedAt) - daysAgo(a.lastActivity || a.updatedAt)).slice(0, 4);
  const staleRows = stale.length ? stale.map((p) => '<div class="row attn row-hover" data-act="open" data-id="' + p.id + '"><div class="r-ico">' + esc(p.name.slice(0, 1).toUpperCase()) + "</div>" +
    '<div><div class="r-name">' + esc(p.name) + '</div><div class="r-sub">Last activity ' + esc(fmtDate(p.lastActivity || p.updatedAt)) + " · " + esc(p.category) + "</div></div>" +
    '<div class="r-time warn">' + daysAgo(p.lastActivity || p.updatedAt) + "d</div></div>").join("")
    : '<div class="empty"><b>Nothing stale</b>Every project has activity in the last ' + STALE_DAYS + " days.</div>";
  return '<div class="stats">' + stats + "</div>" +
    '<div class="grid-2"><div class="card"><div class="card-hd"><div><div class="card-title">Status breakdown</div><div class="card-sub">' + c.total + ' projects across the eight statuses</div></div><a class="card-link" href="#/projects">View all projects</a></div>' + donut(c) + "</div>" +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Activity</div><div class="card-sub">Project updates, last 14 days</div></div></div>' + activityBars() + "</div></div>" +
    '<div class="grid-2b"><div class="card"><div class="card-hd"><div><div class="card-title">Recently updated</div><div class="card-sub">Newest activity first</div></div><a class="card-link" href="#/projects">All projects</a></div><div class="rows">' + recentRows + "</div></div>" +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Needs attention</div><div class="card-sub">Untouched ' + STALE_DAYS + '+ days</div></div></div><div class="rows">' + staleRows + "</div></div></div>";
}

function projectRow(p) {
  const chips = p.stack.length ? p.stack.slice(0, 3).map((s) => '<span class="chip">' + esc(s) + "</span>").join("") : '<span class="muted">Not specified</span>';
  return '<div class="tbl-row row-hover" data-act="open" data-id="' + p.id + '">' +
    '<div class="p-cell"><div class="r-ico">' + esc(p.name.slice(0, 1).toUpperCase()) + "</div><div><b>" + esc(p.name) + "</b>" + (p.nameAr ? '<em dir="rtl">' + esc(p.nameAr) + "</em>" : "") + "</div></div>" +
    '<div class="muted">' + esc(p.category) + "</div><div>" + pill(p.status) + "</div>" +
    '<div class="prio ' + (p.priority === "High" ? "high" : p.priority === "Medium" ? "med" : "low") + '">' + esc(p.priority === "Not specified" ? "—" : p.priority) + "</div>" +
    '<div class="chip-row">' + chips + "</div>" +
    '<div class="muted">' + esc(relTime(p.lastActivity || p.updatedAt)) + "</div></div>";
}
function viewProjects(mode) {
  let list = S.projects.slice();
  if (mode === "active") list = list.filter((p) => ACTIVE_STATUSES.includes(p.status));
  if (S.filter !== "all") list = list.filter((p) => p.status === S.filter);
  if (S.cat !== "all") list = list.filter((p) => p.category === S.cat);
  if (S.search.trim()) {
    const q = norm(S.search);
    list = list.filter((p) => norm([p.name, p.nameAr, p.category, p.description, p.stack.join(" "), p.repo, p.deployUrl, p.notes, p.bugs].join(" ")).includes(q));
  }
  list.sort((a, b) => {
    if (S.sort === "name") return a.name.localeCompare(b.name);
    if (S.sort === "status") return STATUSES.findIndex((s) => s[0] === a.status) - STATUSES.findIndex((s) => s[0] === b.status);
    return Date.parse(b.lastActivity || b.updatedAt || 0) - Date.parse(a.lastActivity || a.updatedAt || 0);
  });
  const c = counts();
  const tabs = [["all", "All", c.total], ["dev", "In Development", c.dev], ["testing", "Testing", c.testing], ["deployed", "Deployed", c.deployed], ["paused", "Paused", c.paused], ["idea", "Idea", c.idea], ["archived", "Archived", c.archived]]
    .map(([k, label, n]) => '<button class="tab' + (S.filter === k ? " on" : "") + '" data-act="filter" data-v="' + k + '">' + label + "<b>" + n + "</b></button>").join("");
  const catOpts = ['<option value="all">Category: All</option>'].concat(CATEGORIES.map((x) => '<option value="' + esc(x) + '"' + (S.cat === x ? " selected" : "") + ">" + esc(x) + "</option>")).join("");
  const sortOpts = [["updated", "Sort: Last updated"], ["name", "Sort: Name"], ["status", "Sort: Status"]].map(([v, l]) => '<option value="' + v + '"' + (S.sort === v ? " selected" : "") + ">" + l + "</option>").join("");
  const rows = list.length ? list.map(projectRow).join("") : '<div class="empty"><b>No projects match</b>Change the filter or the search text.</div>';
  return '<div class="toolbar"><div class="tabs">' + tabs + "</div>" +
    '<div class="filters">' +
    '<input class="in" id="psearch" style="width:220px" placeholder="Filter by name, stack, decision" value="' + esc(S.search) + '">' +
    '<select class="in" style="width:180px" id="pcat">' + catOpts + "</select>" +
    '<select class="in" style="width:160px" id="psort">' + sortOpts + "</select></div></div>" +
    '<div class="card" style="padding:0;overflow:hidden"><div class="tbl"><div class="tbl-hd"><div>Project</div><div>Category</div><div>Status</div><div>Priority</div><div>Stack</div><div>Updated</div></div>' + rows + "</div>" +
    '<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-top:1px solid var(--line)">' +
    '<span class="small">Showing ' + list.length + " of " + S.projects.length + ' projects</span><a class="card-link" href="#/settings">Export JSON · CSV</a></div></div>';
}

function fieldRow(label, control) {
  return '<label class="fld"><span>' + esc(label) + "</span>" + control + "</label>";
}
function textField(p, key, label, ph, opts) {
  const o = opts || {};
  return fieldRow(label, '<input class="in" data-field="' + key + '" data-id="' + p.id + '" value="' + esc(p[key] || "") + '" placeholder="' + esc(ph || "Not specified") + '"' + (o.type ? ' type="' + o.type + '"' : "") + ">");
}
function areaField(p, key, label, ph, rows) {
  return fieldRow(label, '<textarea class="in" rows="' + (rows || 3) + '" data-field="' + key + '" data-id="' + p.id + '" placeholder="' + esc(ph || "Not specified") + '">' + esc(p[key] || "") + "</textarea>");
}
function selectField(p, key, label, options) {
  const opts = options.map(([v, l]) => '<option value="' + esc(v) + '"' + (p[key] === v ? " selected" : "") + ">" + esc(l) + "</option>").join("");
  return fieldRow(label, '<select class="in" data-field="' + key + '" data-id="' + p.id + '">' + opts + "</select>");
}
function viewProject(p) {
  const openTasks = p.tasks.filter((t) => !t.done);
  const doneTasks = p.tasks.filter((t) => t.done);
  const taskHtml = (t) => '<div class="task' + (t.done ? " done" : "") + '"><button class="box' + (t.done ? " done" : "") + '" data-act="toggle-task" data-id="' + p.id + '" data-tid="' + t.id + '" aria-label="toggle task">' + (t.done ? icon("check", "") : "") + "</button>" +
    "<span>" + esc(t.text) + '</span><button class="icon-btn" style="margin-left:auto" data-act="del-task" data-id="' + p.id + '" data-tid="' + t.id + '">' + icon("trash") + "</button></div>";
  const decisions = p.decisions.length ? p.decisions.map((d) => '<div class="decision"><b>' + esc(d.title) + "</b>" + (d.why ? "<p>" + esc(d.why) + "</p>" : "") +
    '<span>' + esc(fmtDate(d.date)) + '</span> <button class="icon-btn" style="margin-left:6px;display:inline-grid" data-act="del-decision" data-id="' + p.id + '" data-did="' + d.id + '">' + icon("trash") + "</button></div>").join("")
    : '<div class="small ns">Not specified</div>';
  const timeline = p.timeline.length ? '<div class="tl">' + p.timeline.slice(0, 40).map((t, i) => '<div class="tl-item' + (i === 0 ? " now" : "") + '"><div class="tl-date">' + esc(fmtDate(t.date)) + '</div><div class="tl-txt">' + esc(t.title) + "</div>" + (t.note ? '<div class="tl-tag">' + esc(t.note) + "</div>" : "") + "</div>").join("") + "</div>"
    : '<div class="small ns">No activity logged yet</div>';
  const fut = p.future.length ? '<div class="rows">' + p.future.map((f, i) => '<div class="row attn"><div class="r-ico">' + (i + 1) + '</div><div><div class="r-name">' + esc(f) + '</div></div><button class="icon-btn" data-act="del-future" data-id="' + p.id + '" data-i="' + i + '">' + icon("trash") + "</button></div>").join("") + "</div>"
    : '<div class="small ns">Not specified</div>';
  const convs = p.conversations.length ? '<div class="rows">' + p.conversations.map((c, i) => '<div class="row attn"><div class="r-ico">' + esc((c.label || "?").slice(0, 1)) + '</div><div><div class="r-name">' + esc(c.label) + '</div><div class="r-sub">' + esc(c.note || "") + "</div></div>" +
    '<div class="r-time">' + esc(c.date ? fmtDate(c.date) : "") + '</div><button class="icon-btn" data-act="del-conv" data-id="' + p.id + '" data-i="' + i + '">' + icon("trash") + "</button></div>").join("") + "</div>"
    : '<div class="small ns">Not specified</div>';
  const stackVal = p.stack.join(", ");
  return '<div class="card"><div class="detail-hd">' +
      '<div class="avatar-lg">' + esc(p.name.slice(0, 1).toUpperCase()) + "</div>" +
      '<div class="detail-title"><h2><input class="in" style="font-size:19px;font-weight:640;background:transparent;border-color:transparent;padding:2px 4px;width:auto;min-width:220px" data-field="name" data-id="' + p.id + '" value="' + esc(p.name) + '">' +
      '<input class="in" dir="rtl" style="font-size:13px;background:transparent;border-color:transparent;padding:2px 4px;width:180px;color:var(--dim)" data-field="nameAr" data-id="' + p.id + '" value="' + esc(p.nameAr || "") + '" placeholder="Arabic name"></h2>' +
      '<div class="detail-meta">' + pill(p.status) + '<span class="chip">' + esc(p.category) + '</span><span class="prio ' + (p.priority === "High" ? "high" : p.priority === "Medium" ? "med" : "low") + '">Priority: ' + esc(p.priority) + "</span>" +
      '<span class="small">Last activity ' + esc(relTime(p.lastActivity || p.updatedAt)) + "</span>" + (p.statusBasis ? '<span class="tag-suggest" title="' + esc(p.statusBasis) + '">status suggested</span>' : "") + "</div></div>" +
      '<div class="detail-actions"><a class="btn" href="#/projects">All projects</a>' + (p.deployUrl ? '<a class="btn" href="' + esc(p.deployUrl) + '" target="_blank" rel="noopener">' + icon("ext") + "Live site</a>" : "") +
      '<button class="btn btn-danger" data-act="delete-project" data-id="' + p.id + '">' + icon("trash") + "Delete</button></div></div></div>" +
    '<div class="grid-2" style="grid-template-columns:1.3fr 1fr"><div class="sec">' +
      '<div class="card"><div class="sect-title">Details</div>' +
        '<div class="grid-2b" style="gap:12px">' + selectField(p, "status", "Status", STATUSES) + selectField(p, "priority", "Priority", PRIORITIES.map((x) => [x, x])) + "</div>" +
        '<div class="grid-2b" style="gap:12px">' + selectField(p, "category", "Category", CATEGORIES.map((x) => [x, x])) + textField(p, "docs", "Documentation", "Link or note") + "</div>" +
        areaField(p, "description", "Description", "What this project is", 3) +
        textField(p, "stackRaw", "Technology stack", "Kotlin, Firebase, AdMob") +
        '<div class="grid-2b" style="gap:12px">' + textField(p, "repo", "GitHub repository", "https://github.com/…") + textField(p, "deployUrl", "Live deployment URL", "https://…") + "</div>" +
        areaField(p, "notes", "Development notes", "Anything worth remembering", 3) +
        areaField(p, "bugs", "Known bugs", "Bugs you know about", 2) +
      "</div>" +
      '<div class="card"><div class="sect-title">Tasks <span class="n">' + openTasks.length + " open</span></div>" + (openTasks.length ? openTasks.map(taskHtml).join("") : '<div class="small ns">No open tasks</div>') +
        '<div class="inline-edit" style="margin-top:10px"><input class="in" id="new-task" placeholder="Add a task and press Enter" data-id="' + p.id + '"><button class="btn btn-sm" data-act="add-task" data-id="' + p.id + '">Add</button></div>' +
        (doneTasks.length ? '<div class="sect-title" style="margin-top:16px">Completed <span class="n">' + doneTasks.length + "</span></div>" + doneTasks.slice(0, 8).map(taskHtml).join("") : "") +
      "</div>" +
      '<div class="card"><div class="sect-title">Future improvements</div>' + fut +
        '<div class="inline-edit" style="margin-top:10px"><input class="in" id="new-future" placeholder="Add an idea" data-id="' + p.id + '"><button class="btn btn-sm" data-act="add-future" data-id="' + p.id + '">Add</button></div></div>' +
    "</div><div class=\"sec\">" +
      '<div class="card"><div class="card-hd"><div><div class="card-title">Activity timeline</div><div class="card-sub">Every logged change</div></div></div>' + timeline + "</div>" +
      '<div class="card"><div class="card-hd"><div><div class="card-title">Decision memory</div><div class="card-sub">What was chosen and why</div></div></div>' + decisions +
        '<div class="inline-edit" style="margin-top:12px;flex-direction:column;align-items:stretch;gap:8px"><input class="in" id="new-dec-title" placeholder="Decision" data-id="' + p.id + '"><input class="in" id="new-dec-why" placeholder="Why" data-id="' + p.id + '"><button class="btn btn-sm" data-act="add-decision" data-id="' + p.id + '">Add decision</button></div></div>' +
      '<div class="card"><div class="sect-title">Related conversations</div>' + convs +
        '<div class="inline-edit" style="margin-top:10px"><input class="in" id="new-conv" placeholder="Conversation or thread" data-id="' + p.id + '"><button class="btn btn-sm" data-act="add-conv" data-id="' + p.id + '">Add</button></div></div>' +
      (p.sources && p.sources.length ? '<div class="card"><div class="sect-title">Where this record came from</div>' + p.sources.map((s) => '<div class="small" style="margin-bottom:5px">' + esc(s) + "</div>").join("") + "</div>" : "") +
    "</div></div>";
}

function viewCategories() {
  const cats = CATEGORIES.concat((S.meta.categories || []).filter((c) => !CATEGORIES.includes(c)));
  const cards = cats.map((cat) => {
    const list = S.projects.filter((p) => p.category === cat);
    const rows = list.slice(0, 5).map((p) => '<div class="row attn row-hover" data-act="open" data-id="' + p.id + '"><div class="r-ico">' + esc(p.name.slice(0, 1).toUpperCase()) + '</div><div><div class="r-name">' + esc(p.name) + '</div><div class="r-sub">' + esc(STATUS_LABEL[p.status]) + "</div></div><div class=\"r-time\">" + esc(relTime(p.lastActivity || p.updatedAt)) + "</div></div>").join("");
    return '<div class="card"><div class="card-hd"><div><div class="card-title">' + esc(cat) + '</div><div class="card-sub">' + list.length + " project" + (list.length === 1 ? "" : "s") + "</div></div>" +
      '<button class="btn btn-sm" data-act="cat-filter" data-v="' + esc(cat) + '">Open</button></div>' + (rows || '<div class="small ns">Nothing here yet</div>') + "</div>";
  }).join("");
  return '<div class="grid-3">' + cards + "</div>" +
    '<div class="card"><div class="sect-title">Add a custom category</div><div class="inline-edit"><input class="in" id="new-cat" placeholder="Category name"><button class="btn btn-sm" data-act="add-category">Add category</button></div></div>';
}

function viewTasks() {
  const open = [], done = [];
  S.projects.forEach((p) => p.tasks.forEach((t) => (t.done ? done : open).push({ p, t })));
  const row = (x, isDone) => '<div class="row attn"><button class="box' + (isDone ? " done" : "") + '" data-act="toggle-task" data-id="' + x.p.id + '" data-tid="' + x.t.id + '">' + (isDone ? icon("check") : "") + "</button>" +
    '<div><div class="r-name">' + esc(x.t.text) + '</div><div class="r-sub"><a class="link" href="#/project/' + x.p.id + '">' + esc(x.p.name) + "</a> · " + esc(STATUS_LABEL[x.p.status]) + "</div></div>" +
    '<div class="r-time">' + esc(isDone ? fmtDate(x.t.doneAt) : fmtDate(x.t.createdAt)) + "</div></div>";
  return '<div class="grid-2b"><div class="card"><div class="card-hd"><div><div class="card-title">Open tasks</div><div class="card-sub">' + open.length + " across " + S.projects.filter((p) => p.tasks.some((t) => !t.done)).length + " projects</div></div></div>" +
    (open.length ? '<div class="rows">' + open.map((x) => row(x, false)).join("") + "</div>" : '<div class="empty"><b>No open tasks</b>Add tasks from any project page.</div>') + "</div>" +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Completed</div><div class="card-sub">' + done.length + " tasks</div></div></div>" +
    (done.length ? '<div class="rows">' + done.slice(0, 20).map((x) => row(x, true)).join("") + "</div>" : '<div class="empty"><b>Nothing completed yet</b></div>') + "</div></div>";
}

function viewTimeline() {
  const all = [];
  S.projects.forEach((p) => p.timeline.forEach((t) => all.push({ p, t })));
  all.sort((a, b) => Date.parse(b.t.date || 0) - Date.parse(a.t.date || 0));
  const rows = all.slice(0, 120).map((x) => '<div class="tl-item"><div class="tl-date">' + esc(fmtDate(x.t.date)) + ' · <a class="link" href="#/project/' + x.p.id + '">' + esc(x.p.name) + "</a></div><div class=\"tl-txt\">" + esc(x.t.title) + "</div>" + (x.t.note ? '<div class="tl-tag">' + esc(x.t.note) + "</div>" : "") + "</div>").join("");
  return '<div class="card"><div class="card-hd"><div><div class="card-title">Everything that happened</div><div class="card-sub">' + all.length + " entries across " + S.projects.length + " projects</div></div></div>" +
    (all.length ? '<div class="tl">' + rows + "</div>" : '<div class="empty"><b>No activity yet</b>Changes you make in the hub are logged here automatically.</div>') + "</div>";
}

/* ------------------------------------------------------------------ assistant */
const STOP = new Set("the my all show find which what projects project is are on in for of and me do does have has was last list need needs attention tell give about with use using built deployed deployment app apps".split(" "));
function matchProject(q) {
  const nq = norm(q);
  let best = null, bestLen = 0;
  S.projects.forEach((p) => {
    [p.name, p.nameAr].filter(Boolean).forEach((nm) => {
      const n = norm(nm);
      if (n && n.length > 2 && nq.includes(n) && n.length > bestLen) { best = p; bestLen = n.length; }
    });
  });
  return best;
}
function tokens(q) { return norm(q).split(" ").filter((w) => w.length > 2 && !STOP.has(w)); }
function projectScore(p, toks) {
  const hay = norm([p.name, p.nameAr, p.category, p.description, p.stack.join(" "), p.repo, p.deployUrl, p.notes, p.bugs, p.decisions.map((d) => d.title + " " + d.why).join(" "), p.tasks.map((t) => t.text).join(" ")].join(" "));
  return toks.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0);
}
function assistantAnswer(q) {
  const t = norm(q);
  const toks = tokens(q);
  const item = (p, sub) => ({ id: p.id, title: p.name, sub: sub || (p.category + " · " + (p.stack.slice(0, 3).join(", ") || "Not specified")), status: p.status });
  const done = (items, text, src) => ({ text, items, source: src });

  // last task / work on a named project
  if (/(last|recent|latest)/.test(t) && /(task|thing|work|update|change|decision)/.test(t)) {
    const p = matchProject(q);
    if (p) {
      const doneTasks = p.tasks.filter((x) => x.done).sort((a, b) => Date.parse(b.doneAt || b.createdAt || 0) - Date.parse(a.doneAt || a.createdAt || 0));
      const tl = p.timeline.slice(0, 3);
      const lines = [];
      if (doneTasks[0]) lines.push("Last completed task: " + doneTasks[0].text + " (" + fmtDate(doneTasks[0].doneAt || doneTasks[0].createdAt) + ").");
      if (tl[0]) lines.push("Latest logged change: " + tl[0].title + " (" + fmtDate(tl[0].date) + ").");
      if (!lines.length) lines.push("Nothing is logged for " + p.name + " yet.");
      return done([item(p)], lines.join(" "), "Answered from the " + p.name + " timeline · " + p.timeline.length + " entries, " + p.tasks.length + " tasks");
    }
  }
  // needs attention
  if (/attention|stale|neglect|forgot|forgotten|idle/.test(t)) {
    const list = S.projects.filter((p) => p.status !== "archived" && daysAgo(p.lastActivity || p.updatedAt) >= STALE_DAYS)
      .sort((a, b) => daysAgo(b.lastActivity || b.updatedAt) - daysAgo(a.lastActivity || a.updatedAt));
    return done(list.map((p) => item(p, "No activity for " + daysAgo(p.lastActivity || p.updatedAt) + " days · " + p.category)),
      list.length ? list.length + " projects have had no activity for " + STALE_DAYS + " days or more." : "Nothing has gone quiet. Every project has activity in the last " + STALE_DAYS + " days.",
      "Filter: last activity older than " + STALE_DAYS + " days · " + S.projects.length + " records");
  }
  // deployed on a host
  const host = (q.match(/(firebase|vercel|netlify|github|cloudflare|heroku|play store|google play|render|railway)/i) || [])[1];
  if (host && /deploy|host|live|publish/.test(t)) {
    const list = S.projects.filter((p) => norm([p.deployUrl, p.notes, p.description].join(" ")).includes(norm(host)));
    return done(list.map((p) => item(p, (p.deployUrl || "No URL stored") + " · last activity " + relTime(p.lastActivity || p.updatedAt))),
      list.length ? list.length + " project" + (list.length === 1 ? "" : "s") + " matched " + host + "." : "No project has " + host + " in its deployment URL or notes.",
      "Filter: deployment mentions " + host);
  }
  // stack / technology
  const techHit = toks.find((w) => S.projects.some((p) => p.stack.some((s) => norm(s).includes(w))));
  if (techHit && /use|using|with|built|stack|made|written/.test(t)) {
    const list = S.projects.filter((p) => p.stack.some((s) => norm(s).includes(techHit)));
    return done(list.map((p) => item(p, p.stack.join(", "))), list.length ? list.length + " project" + (list.length === 1 ? "" : "s") + " list " + techHit + " in the stack." : "No project lists " + techHit + " in its stack.", "Filter: stack contains " + techHit);
  }
  // status
  const statusHit = STATUSES.find(([k, l]) => t.includes(norm(l)) || (k === "dev" && t.includes("development")) || (k === "idea" && t.includes("idea")));
  if (statusHit) {
    const list = S.projects.filter((p) => p.status === statusHit[0]);
    return done(list.map(item), list.length ? list.length + " project" + (list.length === 1 ? "" : "s") + " with status " + statusHit[1] + "." : "No project has status " + statusHit[1] + ".", "Filter: status = " + statusHit[1]);
  }
  // category
  const catHit = CATEGORIES.find((c) => t.includes(norm(c)) || (c === "Android Applications" && /android/.test(t)) || (c === "Content Creation" && /channel|youtube|tiktok|content/.test(t)));
  if (catHit) {
    const list = S.projects.filter((p) => p.category === catHit);
    return done(list.map(item), list.length ? list.length + " project" + (list.length === 1 ? "" : "s") + " in " + catHit + "." : "Nothing in " + catHit + " yet.", "Filter: category = " + catHit);
  }
  // keyword fallback
  if (toks.length) {
    const scored = S.projects.map((p) => ({ p, s: projectScore(p, toks) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 8);
    if (scored.length) {
      return done(scored.map((x) => item(x.p)), scored.length + " project" + (scored.length === 1 ? "" : "s") + " mention " + toks.join(", ") + ".", "Keyword search across names, descriptions, stacks, decisions and tasks");
    }
  }
  return done([], "I could not match that to any project record. Try a project name, a technology (Kotlin, Firebase), a status (paused, deployed), a category, or ask what needs attention.", "No filter applied");
}
function viewAssistant() {
  const log = S.assistantLog.length ? S.assistantLog.map((m) => m.role === "user"
    ? '<div class="msg-user">' + esc(m.text) + "</div>"
    : '<div class="msg-ai"><div class="ai-ico">' + icon("spark") + '</div><div class="ai-body"><p>' + esc(m.answer.text) + "</p>" +
      (m.answer.items.length ? m.answer.items.map((it) => '<div class="result row-hover" data-act="open" data-id="' + it.id + '"><div class="result-hd"><b>' + esc(it.title) + "</b>" + pill(it.status) + '</div><div class="result-sub">' + esc(it.sub) + "</div></div>").join("") : "") +
      '<div class="src">' + icon("layers") + esc(m.answer.source) + "</div></div></div>").join("")
    : '<div class="empty"><b>Ask about any project, decision or task</b>Answers come from your stored records. Nothing is invented: a field with no record shows as Not specified.</div>';
  const chips = ["Show all paused projects", "Which projects use Kotlin?", "Which projects are deployed on Firebase?", "Which projects need attention?", "What was the last task I completed on Masrofy?"]
    .map((c) => '<button class="sg" data-act="ask-chip" data-v="' + esc(c) + '">' + esc(c) + "</button>").join("");
  return '<div class="suggest">' + chips + "</div>" +
    '<div class="chat">' + log + "</div>" +
    '<div class="composer"><input class="in" id="ask" style="border:0;background:transparent;padding:0" placeholder="Ask about any project, decision or task…"><button class="send" data-act="ask" aria-label="ask">' + icon("send") + "</button></div>" +
    '<div class="small">Answers come from your stored project records, decisions and timeline. There is no language model behind this: it runs structured queries over your data, and every answer says which filter produced it.</div>';
}

/* ------------------------------------------------------------------ settings */
function viewSettings() {
  return '<div class="grid-2b">' +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Account</div><div class="card-sub">Signed in to Firestore as</div></div></div>' +
      '<div class="kv"><dt>Email</dt><dd>' + esc(S.user ? S.user.email : "") + "</dd><dt>Projects</dt><dd>" + S.projects.length + "</dd><dt>Last sync</dt><dd>" + esc(S.meta.lastSync ? fmtDate(S.meta.lastSync) + " (" + relTime(S.meta.lastSync) + ")" : "Never") + "</dd></div>" +
      '<div class="modal-actions" style="justify-content:flex-start"><button class="btn" data-act="sync-now">Sync now</button><button class="btn btn-danger" data-act="signout">Sign out</button></div></div>' +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Export</div><div class="card-sub">Everything, in a format you can keep</div></div></div>' +
      '<p class="small" style="margin-bottom:12px">JSON keeps every field including timelines and decisions. CSV flattens the project table for spreadsheets.</p>' +
      '<div class="modal-actions" style="justify-content:flex-start"><button class="btn" data-act="export-json">' + icon("down") + "Export JSON</button><button class=\"btn\" data-act=\"export-csv\">" + icon("down") + "Export CSV</button></div></div>" +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Import</div><div class="card-sub">Bring projects in from a JSON export</div></div></div>' +
      '<p class="small" style="margin-bottom:12px">Duplicates are detected by name before anything is written, and you choose whether to merge.</p>' +
      '<label class="btn" style="display:inline-flex">' + icon("up") + 'Choose JSON file<input type="file" id="import-file" accept="application/json,.json" hidden></label>' +
      '<div style="margin-top:12px"><textarea class="in" id="import-paste" rows="3" placeholder="or paste a JSON export here"></textarea>' +
      '<div class="modal-actions" style="justify-content:flex-start;margin-top:8px"><button class="btn" data-act="import-paste">Import pasted JSON</button></div></div></div>' +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Backups</div><div class="card-sub">Snapshots kept in Firestore</div></div></div>' +
      '<p class="small" style="margin-bottom:12px">A backup stores the full project set at that moment. The ten newest are kept.</p>' +
      '<div class="modal-actions" style="justify-content:flex-start"><button class="btn" data-act="backup-now">Create backup</button><button class="btn" data-act="list-backups">Restore a backup</button></div></div>' +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Memory sync</div><div class="card-sub">How new projects reach this hub</div></div></div>' +
      '<p class="small">Instinct has no event feed into this app, so nothing here updates itself in real time. A scheduled pass reads your memory and conversation archive, extracts project records, and writes them to a sync inbox this app drains on load. A project mentioned in chat appears at the next pass, not instantly.</p>' +
      '<p class="small" style="margin-top:8px">Last pass: ' + esc(S.meta.lastSync ? fmtDate(S.meta.lastSync) : "none yet") + "</p></div>" +
    '<div class="card"><div class="card-hd"><div><div class="card-title">Danger zone</div><div class="card-sub">Irreversible</div></div></div>' +
      '<p class="small" style="margin-bottom:12px">Deletes every project record in Firestore. Export first.</p>' +
      '<button class="btn btn-danger" data-act="wipe">Delete all projects</button></div>' +
  "</div>";
}

/* ------------------------------------------------------------------ actions */
function go(hash) { location.hash = hash; }
function findP(id) { return S.projects.find((p) => p.id === id); }
function rerenderKeep(sel) {
  const el = sel ? $(sel) : null;
  const pos = el ? el.selectionStart : null;
  render();
  const again = sel ? $(sel) : null;
  if (again) { again.focus(); if (pos != null && again.setSelectionRange) { try { again.setSelectionRange(pos, pos); } catch (e) {} } }
}
function newProject() {
  const p = blankProject("New project");
  p.timeline.push({ id: uid(), date: nowIso(), title: "Project created in the hub", note: "", kind: "create" });
  S.projects.push(p);
  save(p.id);
  go("#/project/" + p.id);
}
function addTask(id, text) {
  const p = findP(id); if (!p || !text.trim()) return;
  p.tasks.push({ id: uid(), text: text.trim(), done: false, createdAt: nowIso() });
  touch(p, { title: "Task added: " + text.trim() });
  render();
}
function toggleTask(id, tid) {
  const p = findP(id); if (!p) return;
  const t = p.tasks.find((x) => x.id === tid); if (!t) return;
  t.done = !t.done;
  t.doneAt = t.done ? nowIso() : null;
  touch(p, { title: (t.done ? "Task completed: " : "Task reopened: ") + t.text });
  render();
}
function delTask(id, tid) {
  const p = findP(id); if (!p) return;
  const t = p.tasks.find((x) => x.id === tid); if (!t) return;
  p.tasks = p.tasks.filter((x) => x.id !== tid);
  touch(p, { title: "Task removed: " + t.text });
  render();
}
function addDecision(id) {
  const p = findP(id); if (!p) return;
  const title = ($("#new-dec-title") || {}).value || "";
  const why = ($("#new-dec-why") || {}).value || "";
  if (!title.trim()) { toast("Give the decision a title first.", "err"); return; }
  p.decisions.unshift({ id: uid(), title: title.trim(), why: why.trim(), date: nowIso() });
  touch(p, { title: "Decision recorded: " + title.trim(), kind: "decision" });
  render();
}
function delDecision(id, did) {
  const p = findP(id); if (!p) return;
  p.decisions = p.decisions.filter((d) => d.id !== did);
  touch(p, { title: "Decision removed", kind: "decision" });
  render();
}
function addFuture(id, text) {
  const p = findP(id); if (!p || !text.trim()) return;
  p.future.push(text.trim());
  touch(p, { title: "Future improvement added: " + text.trim() });
  render();
}
function addConv(id, text) {
  const p = findP(id); if (!p || !text.trim()) return;
  p.conversations.push({ label: text.trim(), note: "", date: nowIso() });
  touch(p, { title: "Related conversation linked: " + text.trim() });
  render();
}
function exportJson() {
  const payload = { exportedAt: nowIso(), app: "instinct-project-hub", version: 1, projects: S.projects };
  download("instinct-project-hub-" + nowIso().slice(0, 10) + ".json", JSON.stringify(payload, null, 2));
  toast("JSON export downloaded.");
}
function exportCsv() {
  const cols = ["name", "nameAr", "category", "status", "priority", "stack", "repo", "deployUrl", "docs", "description", "notes", "bugs", "openTasks", "doneTasks", "decisions", "lastActivity"];
  const cell = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const lines = [cols.join(",")];
  S.projects.forEach((p) => {
    lines.push([
      p.name, p.nameAr, p.category, STATUS_LABEL[p.status] || p.status, p.priority, p.stack.join("; "), p.repo, p.deployUrl, p.docs,
      p.description, p.notes, p.bugs, p.tasks.filter((t) => !t.done).map((t) => t.text).join("; "),
      p.tasks.filter((t) => t.done).map((t) => t.text).join("; "), p.decisions.map((d) => d.title).join("; "), p.lastActivity || p.updatedAt
    ].map(cell).join(","));
  });
  download("instinct-project-hub-" + nowIso().slice(0, 10) + ".csv", lines.join("\n"), "text/csv");
  toast("CSV export downloaded.");
}
function importFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try { data = JSON.parse(reader.result); } catch (e) { toast("That file is not valid JSON.", "err"); return; }
    importPayload(data);
  };
  reader.readAsText(file);
}
function importPayload(data) {
  {
    const incoming = Array.isArray(data) ? data : (data.projects || []);
    if (!incoming.length) { toast("No projects found in that file.", "err"); return; }
    const rows = incoming.map((raw) => {
      const rec = normalizeProject(raw);
      const dup = findProject(rec);
      return { rec, dup };
    });
    const dups = rows.filter((r) => r.dup);
    openModal('<h3>Import ' + rows.length + " project" + (rows.length === 1 ? "" : "s") + "</h3>" +
      "<p>" + (dups.length ? dups.length + " look like projects you already have. Merging fills empty fields and adds their tasks, decisions and timeline entries. Nothing is overwritten." : "Nothing here duplicates a project you already have.") + "</p>" +
      '<div class="rows" style="max-height:40vh;overflow:auto">' + rows.map((r) => '<div class="row attn"><div class="r-ico">' + esc(r.rec.name.slice(0, 1)) + '</div><div><div class="r-name">' + esc(r.rec.name) + '</div><div class="r-sub">' + (r.dup ? "Duplicate of " + esc(r.dup.name) : "New project") + "</div></div></div>").join("") + "</div>" +
      '<div class="modal-actions"><button class="btn" data-act="close-modal">Cancel</button>' + (dups.length ? '<button class="btn" data-act="do-import" data-mode="separate">Import as new</button>' : "") +
      '<button class="btn btn-primary" data-act="do-import" data-mode="merge">' + (dups.length ? "Merge duplicates and import" : "Import") + "</button></div>", (root) => {
        root.dataset.pending = "1";
        window.__pendingImport = { rows };
      });
  }
}
async function doImport(mode) {
  const pending = window.__pendingImport;
  if (!pending) return;
  let added = 0, merged = 0;
  for (const r of pending.rows) {
    if (r.dup && mode === "merge") { mergeProject(r.rec); merged++; }
    else if (r.dup && mode === "separate") { r.rec.name = r.rec.name + " (imported)"; S.projects.push(r.rec); save(r.rec.id, true); added++; }
    else { S.projects.push(r.rec); save(r.rec.id, true); added++; }
  }
  window.__pendingImport = null;
  closeModal();
  render();
  toast("Imported: " + added + " added, " + merged + " merged.");
}
async function backupNow() {
  const id = String(Date.now());
  try {
    await setDoc(doc(db, "backups", id), { at: nowIso(), count: S.projects.length, projects: JSON.parse(JSON.stringify(S.projects)) });
    const snap = await getDocs(collection(db, "backups"));
    const docs = snap.docs.map((d) => ({ id: d.id, at: (d.data().at || "") })).sort((a, b) => (a.at < b.at ? 1 : -1));
    for (const old of docs.slice(10)) { try { await deleteDoc(doc(db, "backups", old.id)); } catch (e) {} }
    toast("Backup saved (" + S.projects.length + " projects).");
  } catch (e) { toast("Backup failed: " + (e.code || e.message), "err"); }
}
async function listBackups() {
  try {
    const snap = await getDocs(collection(db, "backups"));
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.at < b.at ? 1 : -1));
    openModal("<h3>Restore a backup</h3><p>Restoring replaces the project records with the snapshot you pick. Create a backup of the current state first if you are unsure.</p>" +
      (rows.length ? '<div class="rows" style="max-height:46vh;overflow:auto">' + rows.map((r) => '<div class="row attn"><div class="r-ico">' + icon("clock") + '</div><div><div class="r-name">' + esc(fmtDate(r.at)) + '</div><div class="r-sub">' + esc((r.count || (r.projects || []).length) + " projects") + "</div></div>" +
        '<button class="btn btn-sm" data-act="restore" data-id="' + r.id + '">Restore</button></div>').join("") + "</div>" : '<div class="empty"><b>No backups yet</b>Create one from Settings.</div>') +
      '<div class="modal-actions"><button class="btn" data-act="close-modal">Close</button></div>');
  } catch (e) { toast("Could not read backups: " + (e.code || e.message), "err"); }
}
async function restoreBackup(id) {
  try {
    const snap = await getDoc(doc(db, "backups", id));
    if (!snap.exists()) { toast("That backup is gone.", "err"); return; }
    const projects = (snap.data().projects || []).map(normalizeProject);
    for (const p of projects) { await setDoc(doc(db, "projects", p.id), JSON.parse(JSON.stringify(p)), { merge: true }); }
    closeModal();
    await boot();
    toast("Restored " + projects.length + " projects.");
  } catch (e) { toast("Restore failed: " + (e.code || e.message), "err"); }
}
async function wipeAll() {
  openModal("<h3>Delete every project?</h3><p>This removes all " + S.projects.length + " project records from Firestore. Backups are not touched. There is no undo.</p>" +
    '<div class="modal-actions"><button class="btn" data-act="close-modal">Cancel</button><button class="btn btn-danger" data-act="wipe-confirm">Delete everything</button></div>');
}
async function wipeConfirm() {
  try {
    for (const p of S.projects) { await deleteDoc(doc(db, "projects", p.id)); }
    S.projects = [];
    closeModal(); render();
    toast("All project records deleted.");
  } catch (e) { toast("Delete failed: " + (e.code || e.message), "err"); }
}
function ask(q) {
  if (!q.trim()) return;
  const answer = assistantAnswer(q);
  S.assistantLog.push({ role: "user", text: q });
  S.assistantLog.push({ role: "assistant", answer });
  render();
  const el = $("#ask"); if (el) el.focus();
}

/* ------------------------------------------------------------------ wiring */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  try {
    switch (act) {
      case "open": go("#/project/" + id); break;
      case "filter": S.filter = el.dataset.v; render(); break;
      case "cat-filter": S.cat = el.dataset.v; S.filter = "all"; go("#/projects"); render(); break;
      case "new-project": newProject(); break;
      case "delete-project":
        openModal("<h3>Delete " + esc((findP(id) || {}).name || "this project") + "?</h3><p>The record, its tasks, decisions and timeline are removed from Firestore. There is no undo.</p>" +
          '<div class="modal-actions"><button class="btn" data-act="close-modal">Cancel</button><button class="btn btn-danger" data-act="delete-confirm" data-id="' + id + '">Delete</button></div>');
        break;
      case "delete-confirm":
        await deleteDoc(doc(db, "projects", id));
        S.projects = S.projects.filter((p) => p.id !== id);
        closeModal(); go("#/projects"); render(); toast("Project deleted.");
        break;
      case "add-task": { const inp = $("#new-task"); addTask(id, inp ? inp.value : ""); break; }
      case "toggle-task": toggleTask(id, el.dataset.tid); break;
      case "del-task": delTask(id, el.dataset.tid); break;
      case "add-decision": addDecision(id); break;
      case "del-decision": delDecision(id, el.dataset.did); break;
      case "add-future": { const inp = $("#new-future"); addFuture(id, inp ? inp.value : ""); break; }
      case "del-future": { const p = findP(id); p.future.splice(Number(el.dataset.i), 1); touch(p, { title: "Future improvement removed" }); render(); break; }
      case "add-conv": { const inp = $("#new-conv"); addConv(id, inp ? inp.value : ""); break; }
      case "del-conv": { const p = findP(id); p.conversations.splice(Number(el.dataset.i), 1); touch(p, { title: "Related conversation removed" }); render(); break; }
      case "add-category": {
        const inp = $("#new-cat"); const v = inp ? inp.value.trim() : "";
        if (!v) { toast("Type a category name first.", "err"); break; }
        S.meta.categories = (S.meta.categories || []).concat([v]);
        await setDoc(doc(db, "meta", "app"), { categories: S.meta.categories }, { merge: true });
        render(); toast("Category added.");
        break;
      }
      case "export-json": exportJson(); break;
      case "export-csv": exportCsv(); break;
      case "backup-now": await backupNow(); break;
      case "list-backups": await listBackups(); break;
      case "restore": await restoreBackup(id); break;
      case "wipe": await wipeAll(); break;
      case "wipe-confirm": await wipeConfirm(); break;
      case "import-paste": {
        const box = $("#import-paste");
        const txt = box ? box.value.trim() : "";
        if (!txt) { toast("Paste a JSON export first.", "err"); break; }
        let data;
        try { data = JSON.parse(txt); } catch (e) { toast("That is not valid JSON.", "err"); break; }
        importPayload(data);
        break;
      }
      case "do-import": await doImport(el.dataset.mode); break;
      case "close-modal": closeModal(); break;
      case "sync-now": { const n = await drainSyncInbox(); render(); toast(n ? "Synced " + n + " records." : "Nothing new to sync.", "info"); break; }
      case "signout": await signOut(auth); location.reload(); break;
      case "ask": { const inp = $("#ask"); ask(inp ? inp.value : ""); if (inp) inp.value = ""; break; }
      case "ask-chip": ask(el.dataset.v); break;
      case "focus-search": go("#/projects"); S.search = ""; render(); setTimeout(() => { const s = $("#psearch"); if (s) s.focus(); }, 30); break;
      case "nav-toggle": { const sb = $("#sidebar"); if (sb) sb.classList.toggle("open"); break; }
      default: break;
    }
  } catch (err) {
    toast("Action failed: " + (err.code || err.message || err), "err");
  }
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "psearch") { S.search = el.value; rerenderKeep("#psearch"); return; }
  const f = el.dataset && el.dataset.field;
  if (!f) return;
  const p = findP(el.dataset.id);
  if (!p) return;
  if (f === "stackRaw") {
    p.stack = el.value.split(",").map((s) => s.trim()).filter(Boolean);
    touch(p);
    return;
  }
  const before = p[f];
  p[f] = el.value;
  if (f === "status" && before !== el.value) touch(p, { title: "Status changed: " + (STATUS_LABEL[before] || before) + " → " + STATUS_LABEL[el.value], kind: "status" });
  else if (f === "priority" && before !== el.value) touch(p, { title: "Priority changed to " + el.value, kind: "priority" });
  else touch(p);
  if (f === "name" || f === "category" || f === "status" || f === "priority") { renderSidebar(); const t = $(".page-title h1"); if (t && f === "name") t.textContent = p.name; }
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "pcat") { S.cat = el.value; render(); return; }
  if (el.id === "psort") { S.sort = el.value; render(); return; }
  if (el.id === "import-file" && el.files && el.files[0]) { importFile(el.files[0]); el.value = ""; return; }
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const t = e.target;
  if (t.id === "new-task") { e.preventDefault(); addTask(t.dataset.id, t.value); }
  if (t.id === "new-future") { e.preventDefault(); addFuture(t.dataset.id, t.value); }
  if (t.id === "new-conv") { e.preventDefault(); addConv(t.dataset.id, t.value); }
  if (t.id === "new-dec-why") { e.preventDefault(); addDecision(t.dataset.id); }
  if (t.id === "ask") { e.preventDefault(); ask(t.value); t.value = ""; }
  if (t.id === "new-cat") { e.preventDefault(); document.querySelector('[data-act="add-category"]').click(); }
});
window.addEventListener("hashchange", render);
window.addEventListener("online", () => toast("Back online."));
window.addEventListener("offline", () => toast("Offline. Changes stay on screen and save when the connection returns.", "err"));
window.addEventListener("error", (ev) => { if (ev.message && /firestore|permission|network/i.test(ev.message)) toast("Background error: " + ev.message, "err"); });
render();

/* ============================================================
   RELAY PEN — 함께 쓰는 릴레이 소설 플랫폼
   Single-page app (Firebase Auth + Cloud Firestore)
   ============================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, signInWithRedirect, getRedirectResult, GoogleAuthProvider,
  signOut, updateProfile, sendPasswordResetEmail, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, serverTimestamp, runTransaction, Timestamp,
  arrayUnion, deleteField
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

/* ---------- Firebase project config ---------- */
const firebaseConfig = {
  apiKey: "AIzaSyA3ls_3fUX-YiZNjPJh-jG4qCe4TAz4Tbc",
  authDomain: "relay-pen.firebaseapp.com",
  projectId: "relay-pen",
  storageBucket: "relay-pen.firebasestorage.app",
  messagingSenderId: "958041803264",
  appId: "1:958041803264:web:c4da84e8b3c381f8eda6e5"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
setPersistence(auth, browserLocalPersistence).catch(function () {});

/* ---------- Constants ---------- */
const ADMIN_EMAILS = ["woolim600@gmail.com", "atelier.select.kr@gmail.com"];
const GENRES = ["미스터리", "스릴러", "판타지", "로맨스", "SF", "일상", "공포", "역사", "기타"];
const TIERS = [
  { label: "시작의 펜", price: 1000, pens: 3 },
  { label: "이야기의 펜", price: 3000, pens: 10, best: true },
  { label: "걸작의 펜", price: 5000, pens: 20 }
];
const ROUND_DAYS = [1, 2, 3, 5, 7];
const TARGET_CHAPTERS = [4, 6, 8, 10, 12];
const MIN_CONTENT = 30;
const PEN_SVG = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 1.6 18.4 6l-1.7 7.3L12 22.6 7.3 13.3 5.6 6 12 1.6Z" fill="#f2dfb0" stroke="#fff3d6" stroke-width=".6" stroke-linejoin="round"/><circle cx="12" cy="10.2" r="1.5" fill="#0a1120"/><path d="M12 11.7v9" stroke="#0a1120" stroke-width="1.1" stroke-linecap="round"/></svg>';

/* ---------- State ---------- */
const state = {
  user: null,
  userDoc: null,
  pendingNickname: null,
  route: { name: "home" },
  rooms: [],
  roomsLoaded: false,
  roomsError: null,
  homeFilter: "all",
  donation: null,
  room: null,          // null=loading, false=not found, object=room
  chapters: [],
  candidates: [],
  myVote: null,
  expanded: {},
  adminTab: "requests",
  requests: null,      // all pen_requests (admin)
  adminExpandedRoom: null,
  adminRoomDetail: null,
  penTier: 1,
  myRequests: [],
  authTab: "login",
  editor: null,        // { kind: 'candidate' | 'turn' }
  busy: false
};
const subs = { global: [], route: [] };

/* ---------- Small utilities ---------- */
function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function param(s) { return String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }
function tsToDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate();
  if (typeof ts.seconds === "number") return new Date(ts.seconds * 1000);
  const d = new Date(ts);
  return isNaN(d.getTime()) ? null : d;
}
function tsMs(ts) { const d = tsToDate(ts); return d ? d.getTime() : 0; }
function pad2(n) { return n < 10 ? "0" + n : "" + n; }
function fmtDate(d) {
  if (!d) return "—";
  return (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}
function timeAgo(ts) {
  const d = tsToDate(ts);
  if (!d) return "";
  const diff = Date.now() - d.getTime();
  if (diff < 60000) return "방금 전";
  if (diff < 3600000) return Math.floor(diff / 60000) + "분 전";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "시간 전";
  if (diff < 86400000 * 7) return Math.floor(diff / 86400000) + "일 전";
  return (d.getMonth() + 1) + "월 " + d.getDate() + "일";
}
function initialOf(name) {
  const n = String(name || "?").trim();
  return n ? n.charAt(0).toUpperCase() : "?";
}
function paragraphs(text) {
  return String(text || "")
    .split(/\n{2,}|\n/)
    .map(function (p) { return p.trim(); })
    .filter(function (p) { return p.length > 0; })
    .map(function (p) { return "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>"; })
    .join("");
}
function avatarInner(u) {
  if (!u) return "?";
  if (u.photoURL) return '<img src="' + esc(u.photoURL) + '" alt="" referrerpolicy="no-referrer" />';
  return esc(initialOf(u.displayName || u.authorName || u.name || "?"));
}
function avatarHtml(u, cls) {
  return '<span class="avatar ' + (cls || "") + '">' + avatarInner(u) + "</span>";
}
function isAdminUser() {
  const u = state.user;
  if (!u) return false;
  const email = (u.email || "").toLowerCase();
  if (ADMIN_EMAILS.indexOf(email) === -1) return false;
  if (u.emailVerified) return true;
  const providers = u.providerData || [];
  for (let i = 0; i < providers.length; i++) {
    if (providers[i].providerId === "google.com") return true;
  }
  return false;
}
function currentName() {
  if (state.userDoc && state.userDoc.displayName) return state.userDoc.displayName;
  const u = state.user;
  if (!u) return "작가";
  if (u.displayName) return u.displayName;
  if (u.email) return u.email.split("@")[0];
  return "작가";
}
function currentPens() {
  return state.userDoc && typeof state.userDoc.pens === "number" ? state.userDoc.pens : 0;
}
function modeBadge(mode) {
  return mode === "vote"
    ? '<span class="badge badge-vote">🏆 투표 채택방</span>'
    : '<span class="badge badge-turn">⚡ 선착순 턴제방</span>';
}
function friendlyError(e) {
  const code = (e && e.code) || "";
  const map = {
    "auth/invalid-credential": "이메일 또는 비밀번호가 올바르지 않습니다.",
    "auth/invalid-login-credentials": "이메일 또는 비밀번호가 올바르지 않습니다.",
    "auth/wrong-password": "비밀번호가 올바르지 않습니다.",
    "auth/user-not-found": "가입된 계정을 찾을 수 없습니다.",
    "auth/invalid-email": "이메일 형식이 올바르지 않습니다.",
    "auth/email-already-in-use": "이미 가입된 이메일입니다. 로그인해 주세요.",
    "auth/weak-password": "비밀번호는 6자 이상이어야 합니다.",
    "auth/missing-password": "비밀번호를 입력해 주세요.",
    "auth/popup-closed-by-user": "Google 로그인 창이 닫혔습니다. 다시 시도해 주세요.",
    "auth/cancelled-popup-request": "Google 로그인 창이 닫혔습니다. 다시 시도해 주세요.",
    "auth/popup-blocked": "팝업이 차단되었습니다. 다시 시도해 주세요.",
    "auth/too-many-requests": "시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    "auth/network-request-failed": "네트워크 연결을 확인해 주세요.",
    "auth/operation-not-allowed": "현재 이 로그인 방법을 사용할 수 없습니다.",
    "auth/unauthorized-domain": "현재 도메인에서 로그인이 허용되지 않았습니다. 관리자에게 알려 주세요.",
    "permission-denied": "권한이 없습니다. 로그인 상태를 확인해 주세요."
  };
  if (map[code]) return map[code];
  const msg = (e && e.message) || "";
  if (msg === "PEN_REQUIRED") return "펜이 부족합니다. 후원 · 충전 후 다시 시도해 주세요.";
  if (msg && !/^firebase|internal/i.test(msg) && msg.length < 80) return msg;
  return "문제가 발생했습니다. 잠시 후 다시 시도해 주세요.";
}

/* ---------- Toast ---------- */
function toast(message, kind) {
  const root = $("toast-root");
  const el = document.createElement("div");
  el.className = "toast " + (kind || "");
  el.textContent = message;
  root.appendChild(el);
  setTimeout(function () { el.style.opacity = "0"; el.style.transition = "opacity .25s"; }, 3200);
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3600);
}

/* ---------- Modal helpers ---------- */
const modalStack = [];
function openModal(innerHtml, className) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML =
    '<div class="modal ' + (className || "") + '" role="dialog" aria-modal="true">' +
    '<button class="modal-close" type="button" aria-label="닫기" data-modal-close>✕</button>' +
    innerHtml + "</div>";
  overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) closeModal(overlay, true); });
  const closeBtn = overlay.querySelector("[data-modal-close]");
  if (closeBtn) closeBtn.addEventListener("click", function () { closeModal(overlay, true); });
  $("modal-root").appendChild(overlay);
  modalStack.push(overlay);
  document.body.style.overflow = "hidden";
  return overlay;
}
function closeModal(overlay, allowCallback) {
  if (!overlay) return;
  const idx = modalStack.indexOf(overlay);
  if (idx === -1) return;
  if (allowCallback === true && overlay._onCancel) { overlay._onCancel(); }
  modalStack.splice(idx, 1);
  if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  if (modalStack.length === 0) document.body.style.overflow = "";
}
function closeTopModal() {
  if (modalStack.length) closeModal(modalStack[modalStack.length - 1], true);
}
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && modalStack.length) closeTopModal();
});
function confirmDialog(title, message, okText, danger) {
  return new Promise(function (resolve) {
    const overlay = openModal(
      '<div class="modal-kicker">RELAY PEN</div>' +
      '<h2 class="modal-title">' + esc(title) + "</h2>" +
      '<p class="confirm-body">' + esc(message) + "</p>" +
      '<div class="confirm-actions">' +
      '<button class="btn btn-soft" type="button" data-cancel>취소</button>' +
      '<button class="btn ' + (danger ? "btn-danger" : "btn-gold") + '" type="button" data-ok>' + esc(okText || "확인") + "</button>" +
      "</div>"
    );
    let done = false;
    function finish(v) {
      if (done) return; done = true;
      closeModal(overlay, false);
      resolve(v);
    }
    overlay._onCancel = function () { if (!done) { done = true; resolve(false); } };
    overlay.querySelector("[data-cancel]").addEventListener("click", function () { finish(false); });
    overlay.querySelector("[data-ok]").addEventListener("click", function () { finish(true); });
  });
}

/* ============================================================
   CHROME (header, tabbar)
   ============================================================ */
function routeName() {
  if (state.route.name === "room") return "home";
  return state.route.name;
}
function renderHeader() {
  const el = $("header-right");
  const adminTab = $("nav-admin");
  if (adminTab) adminTab.classList.toggle("hidden", !isAdminUser());
  // desktop nav active state
  const navLinks = document.querySelectorAll("#header-nav [data-nav]");
  navLinks.forEach(function (a) {
    const key = a.getAttribute("data-nav");
    a.classList.toggle("active", key === routeName() || (key === "pen" && false));
  });
  if (state.user && state.userDoc) {
    el.innerHTML =
      '<button class="pen-chip" type="button" onclick="RP.openPen()" title="펜 충전" aria-label="보유 펜 ' + currentPens() + '개, 펜 충전">' +
      PEN_SVG + "<span>" + currentPens() + "</span><span class=\"plus\">펜</span></button>" +
      '<button class="avatar" type="button" onclick="RP.openProfile()" title="' + esc(currentName()) + '" aria-label="내 정보">' + avatarInner(state.userDoc.photoURL ? state.userDoc : state.user) + "</button>";
  } else if (state.user) {
    el.innerHTML = '<span class="pen-chip" style="opacity:.55">' + PEN_SVG + "<span>…</span></span>";
  } else {
    el.innerHTML =
      '<button class="btn btn-ghost btn-sm desk-only" type="button" onclick="RP.openAuth(\'login\')">로그인</button>' +
      '<button class="pen-chip" type="button" onclick="RP.openPen()" title="펜 충전">' + PEN_SVG + '<span class="plus">펜 충전</span></button>';
  }
}
function updateTabbar() {
  const badge = $("tab-pen-badge");
  if (!badge) return;
  if (state.user && state.userDoc) {
    badge.textContent = String(currentPens());
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
  const items = document.querySelectorAll(".tb-item");
  items.forEach(function (b) {
    const key = b.getAttribute("data-tab");
    b.classList.toggle("active", (key === "home" && state.route.name === "home") || (key === "me" && state.route.name === "admin"));
  });
}

/* ============================================================
   ROUTER
   ============================================================ */
function parseRoute() {
  const h = location.hash || "#/";
  if (h.indexOf("#/room/") === 0) {
    const id = h.slice("#/room/".length).split(/[?#]/)[0];
    if (id) return { name: "room", roomId: decodeURIComponent(id) };
  }
  if (h === "#/admin" || h.indexOf("#/admin?") === 0) return { name: "admin" };
  return { name: "home" };
}
function cleanupRouteSubs() {
  subs.route.forEach(function (fn) { try { fn(); } catch (e) {} });
  subs.route = [];
  if (state.voteSub) { try { state.voteSub(); } catch (e) {} state.voteSub = null; }
}
function onRoute() {
  const r = parseRoute();
  state.route = r;
  cleanupRouteSubs();
  window.scrollTo(0, 0);
  if (r.name === "room") mountRoom(r.roomId);
  else if (r.name === "admin") mountAdmin();
  else renderHome();
  renderHeader();
  updateTabbar();
}
function navigate(hash) {
  if (location.hash === hash) onRoute();
  else location.hash = hash;
}

/* ============================================================
   GLOBAL SUBSCRIPTIONS (rooms + donation)
   ============================================================ */
function startGlobalSubs() {
  const roomsQ = query(collection(db, "rooms"), orderBy("updatedAt", "desc"), limit(80));
  subs.global.push(onSnapshot(roomsQ, function (snap) {
    state.rooms = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
    state.roomsLoaded = true;
    state.roomsError = null;
    if (state.route.name === "home") renderHome();
    if (state.route.name === "admin") renderAdmin();
  }, function (err) {
    console.error("rooms snapshot error", err);
    state.roomsLoaded = true;
    state.roomsError = friendlyError(err);
    if (state.route.name === "home") renderHome();
  }));
  subs.global.push(onSnapshot(doc(db, "settings", "donation"), function (snap) {
    state.donation = snap.exists() ? snap.data() : null;
    if (penModalEl) renderPenModalBody();
    if (state.route.name === "admin") renderAdmin();
  }, function (err) { console.warn("donation snapshot", err); }));
}

/* ============================================================
   HOME
   ============================================================ */
function deadlineInfo(room) {
  if (!room || room.mode !== "vote") return null;
  const d = tsToDate(room.roundDeadline);
  if (!d) return null;
  const diff = d.getTime() - Date.now();
  if (diff <= 0) return { over: true, text: "마감 시간 도래", date: d };
  const h = Math.floor(diff / 3600000);
  if (h < 1) {
    const m = Math.max(1, Math.floor(diff / 60000));
    return { over: false, text: "D-day · " + m + "분 남음", date: d };
  }
  if (h < 24) return { over: false, text: "D-day · " + h + "시간 남음", date: d };
  const days = Math.ceil(h / 24);
  return { over: false, text: "D-" + days + " · " + fmtDate(d) + " 마감", date: d };
}

function roomCardHtml(r) {
  const dl = deadlineInfo(r);
  const closed = r.status !== "open";
  let taskText = "";
  if (closed) taskText = '<span class="badge badge-closed">완결</span>';
  else if (r.mode === "vote") taskText = dl ? ('<span class="deadline-pill' + (dl.over ? " over" : "") + '">' + (dl.over ? "⏰ " : "⏳ ") + esc(dl.text) + "</span>") : "";
  else taskText = '<span class="badge badge-open">✍️ 다음 챕터 ' + ((r.chapterCount || 0) + 1) + "장</span>";
  const footRight = closed ? "완결작 읽기" : (r.mode === "vote" ? "후보 보기 · 투표" : "이어 쓰기");
  return (
    '<button class="room-card" type="button" onclick="RP.go(\'#/room/' + esc(param(r.id)) + '\')">' +
      '<div class="top-row">' + modeBadge(r.mode) +
        '<span class="badge badge-genre">' + esc(r.genre || "기타") + "</span>" +
        (closed ? '<span class="badge badge-closed">완결</span>' : (r.mode === "vote" ? '<span class="badge badge-round">ROUND ' + (r.round || 1) + "</span>" : "")) +
        (r.mode === "vote" && !closed && dl && dl.over ? '<span class="badge badge-hot">마감 도래</span>' : "") +
      "</div>" +
      "<h3>" + esc(r.title) + "</h3>" +
      '<p class="theme">“' + esc(r.theme) + "”</p>" +
      '<p class="excerpt">' + esc(r.prologue) + "</p>" +
      '<div class="card-foot">' +
        '<div class="meta">' +
          "<span>📖 챕터 " + (r.chapterCount || 0) + "</span>" +
          "<span>✍️ 작가 " + (r.participantCount || 0) + "</span>" +
          (closed ? "" : taskText) +
        "</div>" +
        '<span class="go">' + footRight + " →</span>" +
      "</div>" +
    "</button>"
  );
}

function renderHome() {
  if (state.route.name !== "home") return;
  const appEl = $("app");
  const rooms = state.rooms || [];
  const openCount = rooms.filter(function (r) { return r.status === "open"; }).length;
  const totalChapters = rooms.reduce(function (a, r) { return a + (r.chapterCount || 0); }, 0);
  const totalWriters = rooms.reduce(function (a, r) { return a + (r.participantCount || 0); }, 0);
  const filtered = state.homeFilter === "all" ? rooms : rooms.filter(function (r) { return r.mode === state.homeFilter; });

  let gridHtml = "";
  if (!state.roomsLoaded) {
    gridHtml = '<div class="loading-block" style="grid-column:1/-1"><div class="spinner"></div><div>이야기 서재를 불러오는 중…</div></div>';
  } else if (state.roomsError) {
    gridHtml = '<div class="empty-state"><div class="big">📚</div><h4>이야기를 불러오지 못했어요</h4><p>' + esc(state.roomsError) + "</p></div>";
  } else if (!filtered.length) {
    gridHtml = '<div class="empty-state"><div class="big">🖋️</div><h4>아직 이 모드의 이야기가 없어요</h4><p>첫 번째 이야기의 주인공이 되어 보세요. 방을 만들면 바로 첫 챕터의 문이 열립니다.</p>' +
      '<button class="btn btn-gold" type="button" onclick="RP.openCreateRoom()">✒️ 새 이야기 시작하기 · 🖋 1펜</button></div>';
  } else {
    gridHtml = filtered.map(roomCardHtml).join("");
  }

  appEl.innerHTML =
    '<div class="view home-view">' +
      '<section class="hero">' +
        "<div>" +
          '<div class="hero-eyebrow">Relay Novel Platform</div>' +
          "<h1>한 사람이 시작하고,<br><em>모두가 이어 쓰는</em> 이야기.</h1>" +
          '<p class="lead">RELAY PEN은 한 문장씩, 한 챕터씩 작가들이 이어 써 내려가는 릴레이 소설 플랫폼입니다. 투표로 다음 장을 정하거나, 선착순으로 펜을 들어 바로 이어 쓰세요. <strong style="color:var(--gold-bright);font-weight:600">읽기는 언제나 무료</strong>입니다.</p>' +
          '<div class="hero-cta">' +
            '<button class="btn btn-gold btn-lg" type="button" onclick="RP.openCreateRoom()">✒️ 새 이야기 시작하기 <span style="opacity:.75;font-weight:600">🖋 1펜</span></button>' +
            '<button class="btn btn-ghost btn-lg" type="button" onclick="RP.scrollToRooms()">이야기 둘러보기</button>' +
          "</div>" +
        "</div>" +
        '<div class="hero-art" aria-hidden="true">' +
          '<div class="ring"></div><div class="ring r2"></div>' +
          '<svg class="big-nib" viewBox="0 0 24 24" fill="none"><path d="M12 1.6 18.4 6l-1.7 7.3L12 22.6 7.3 13.3 5.6 6 12 1.6Z" fill="#e9cf96" stroke="#f6e7bd" stroke-width=".5" stroke-linejoin="round"/><circle cx="12" cy="10.2" r="1.55" fill="#0a1120" stroke="#f6e7bd" stroke-width=".6"/><path d="M12 11.8v9" stroke="#0a1120" stroke-width="1" stroke-linecap="round"/></svg>' +
          '<span class="float-note fn1">제1장 · 시작의 밤</span>' +
          '<span class="float-note fn2">다음 차례를 잡아라 ⚡</span>' +
        "</div>" +
      "</section>" +
      '<div class="stats-row">' +
        '<div class="stat"><div class="num">' + openCount + '</div><div class="lbl">진행 중인 이야기</div></div>' +
        '<div class="stat"><div class="num">' + totalChapters + '</div><div class="lbl">완성된 챕터</div></div>' +
        '<div class="stat"><div class="num">' + totalWriters + '</div><div class="lbl">참여한 작가</div></div>' +
      "</div>" +
      '<div class="mode-explain">' +
        '<div class="mode-card"><div class="m-ic">🏆</div><div><h3>투표 채택방</h3><p>여러 작가가 다음 챕터 후보를 제출하고, 가장 많은 표를 받은 후보가 정식 챕터로 채택됩니다. 라운드마다 다시 투표!</p></div></div>' +
        '<div class="mode-card"><div class="m-ic">⚡</div><div><h3>선착순 턴제방</h3><p>다음 차례를 잡은 작가가 바로 이어 씁니다. 한 사람이 연속으로 두 번 쓸 수 없어, 이야기가 자연스럽게 이어집니다.</p></div></div>' +
      "</div>" +
      '<div class="section-head" id="rooms">' +
        "<div><h2>이야기 서재</h2><div class=\"desc\">진행 중인 릴레이 소설에 참여해 보세요. 읽기는 누구나 무료입니다.</div></div>" +
        '<div class="filter-row">' +
          '<button class="chip' + (state.homeFilter === "all" ? " active" : "") + '" type="button" onclick="RP.setFilter(\'all\')">전체</button>' +
          '<button class="chip' + (state.homeFilter === "vote" ? " active" : "") + '" type="button" onclick="RP.setFilter(\'vote\')">🏆 투표 채택방</button>' +
          '<button class="chip' + (state.homeFilter === "turn" ? " active" : "") + '" type="button" onclick="RP.setFilter(\'turn\')">⚡ 선착순 턴제방</button>' +
        "</div>" +
      "</div>" +
      '<div class="room-grid" id="room-grid">' + gridHtml + "</div>" +
    "</div>";
}

/* ============================================================
   ROOM VIEW
   ============================================================ */
function mountRoom(roomId) {
  state.room = null;
  state.chapters = [];
  state.candidates = [];
  state.myVote = null;
  state.roomError = null;
  state.expanded = {};
  renderRoom();
  const roomRef = doc(db, "rooms", roomId);
  subs.route.push(onSnapshot(roomRef, function (snap) {
    if (!snap.exists()) { state.room = false; renderRoom(); return; }
    state.room = Object.assign({ id: snap.id }, snap.data());
    renderRoom();
  }, function (err) {
    console.error("room snapshot", err);
    state.room = false;
    state.roomError = friendlyError(err);
    renderRoom();
  }));
  const chQ = query(collection(db, "rooms", roomId, "chapters"), orderBy("index", "asc"));
  subs.route.push(onSnapshot(chQ, function (snap) {
    state.chapters = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
    renderRoom();
  }, function (err) { console.warn("chapters snapshot", err); }));
  const candQ = query(collection(db, "rooms", roomId, "candidates"), orderBy("createdAt", "desc"));
  subs.route.push(onSnapshot(candQ, function (snap) {
    state.candidates = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
    renderRoom();
  }, function (err) { console.warn("candidates snapshot", err); }));
  subscribeMyVote(roomId);
}
function subscribeMyVote(roomId) {
  if (state.voteSub) { try { state.voteSub(); } catch (e) {} state.voteSub = null; }
  if (!state.user) { state.myVote = null; return; }
  state.voteSub = onSnapshot(doc(db, "rooms", roomId, "votes", state.user.uid), function (snap) {
    state.myVote = snap.exists() ? snap.data() : null;
    renderRoom();
  }, function (err) { console.warn("vote snapshot", err); });
}

function renderRoom() {
  if (state.route.name !== "room") return;
  const appEl = $("app");
  const roomId = state.route.roomId;
  if (state.room === null) {
    appEl.innerHTML = '<div class="view room-view"><div class="loading-block"><div class="spinner"></div><div>이야기책을 펼치는 중…</div></div></div>';
    return;
  }
  if (state.room === false) {
    appEl.innerHTML =
      '<div class="view room-view"><button class="back-link" type="button" onclick="RP.go(\'#/\')">← 서재로 돌아가기</button>' +
      '<div class="empty-state"><div class="big">🔍</div><h4>이야기를 찾을 수 없어요</h4><p>' + esc(state.roomError || "삭제되었거나 존재하지 않는 방입니다.") + "</p>" +
      '<button class="btn btn-gold" type="button" onclick="RP.go(\'#/\')">서재로 돌아가기</button></div></div>';
    return;
  }
  const r = state.room;
  const user = state.user;
  const admin = isAdminUser();
  const isOwner = !!(user && r.ownerId === user.uid);
  const canManage = isOwner || admin;
  const open = r.status === "open";
  const mode = r.mode;
  const chapterCount = r.chapterCount || 0;
  const nextIndex = chapterCount + 1;

  /* --- candidates for vote mode (current round) --- */
  const round = r.round || 1;
  const roundCands = state.candidates
    .filter(function (c) { return (c.round || 1) === round; })
    .slice()
    .sort(function (a, b) {
      const dv = (b.voteCount || 0) - (a.voteCount || 0);
      if (dv !== 0) return dv;
      return tsMs(a.createdAt) - tsMs(b.createdAt);
    });
  const myVote = (state.myVote && state.myVote.round === round) ? state.myVote : null;

  /* --- deadline / progress --- */
  const dl = deadlineInfo(r);
  const target = r.targetChapters || 8;
  const pct = Math.min(100, Math.round((chapterCount / target) * 100));

  /* --- prologue --- */
  const prologueHtml =
    '<section class="prologue-card">' +
      '<div class="tag">PROLOGUE · 프롤로그</div>' +
      '<div class="story-body">' + paragraphs(r.prologue) + "</div>" +
    "</section>";

  /* --- chapters --- */
  let chaptersHtml = "";
  if (!state.chapters.length) {
    chaptersHtml =
      '<div class="empty-state" style="padding:34px 20px">' +
        '<div class="big">' + (mode === "vote" ? "🗳️" : "✍️") + "</div>" +
        "<h4>아직 첫 챕터가 없어요</h4>" +
        "<p>" + (mode === "vote" ? "첫 번째 후보 챕터를 제출해 이 이야기를 시작해 보세요." : "첫 번째 턴을 잡고 제1장을 이어 써 보세요.") + "</p>" +
      "</div>";
  } else {
    chaptersHtml = state.chapters.map(function (ch, i) {
      const sourceBadge = ch.source === "vote"
        ? '<span class="badge badge-vote adopted-flag">🏆 투표 채택' + (ch.votes != null ? " · " + ch.votes + "표" : "") + "</span>"
        : '<span class="badge badge-turn adopted-flag">⚡ 선착순 턴</span>';
      return (
        '<article class="chapter" id="ch-' + (ch.index || i + 1) + '">' +
          '<div class="ch-head">' +
            '<span class="ch-no">CHAPTER ' + pad2(ch.index || i + 1) + "</span>" +
            "<h3>" + esc(ch.title || ("제" + (ch.index || i + 1) + "장")) + "</h3>" +
          "</div>" +
          '<div class="ch-meta">' +
            '<span class="avatar sm">' + esc(initialOf(ch.authorName)) + "</span>" +
            "<span>" + esc(ch.authorName || "익명 작가") + "</span>" +
            '<span class="dot">·</span><span>' + esc(timeAgo(ch.createdAt)) + "</span>" +
            '<span class="dot">·</span><span>' + esc(fmtDate(tsToDate(ch.createdAt))) + "</span>" +
            sourceBadge +
          "</div>" +
          '<div class="story-body">' + paragraphs(ch.content) + "</div>" +
        "</article>"
      );
    }).join("");
  }

  /* --- candidates list (vote mode, open) --- */
  let candidatesHtml = "";
  if (mode === "vote" && open) {
    let listHtml = "";
    if (!roundCands.length) {
      listHtml = '<div class="empty-state" style="padding:36px 20px"><div class="big">🗳️</div><h4>아직 이번 라운드 후보가 없어요</h4><p>첫 후보를 제출하고 라운드의 포문을 열어 보세요. 후보 1편당 🖋 1펜이 사용됩니다.</p>' +
        '<button class="btn btn-gold" type="button" onclick="RP.openEditor(\'candidate\')">✍️ 후보 챕터 제출하기 · 🖋 1펜</button></div>';
    } else {
      listHtml = roundCands.map(function (c, idx) {
        const expanded = !!state.expanded[c.id];
        const votedThis = !!(myVote && myVote.candidateId === c.id);
        const leader = idx === 0 && (c.voteCount || 0) > 0;
        let voteBtn;
        if (!user) {
          voteBtn = '<button class="btn btn-gold btn-sm" type="button" onclick="RP.openAuth(\'login\')">로그인 후 투표</button>';
        } else if (votedThis) {
          voteBtn = '<div class="voted-flag">✓ 내가 투표한 후보</div>';
        } else if (myVote) {
          voteBtn = '<button class="btn btn-soft btn-sm" type="button" disabled>이번 라운드 투표 완료</button>';
        } else {
          voteBtn = '<button class="btn btn-gold btn-sm" type="button" onclick="RP.vote(\'' + esc(param(c.id)) + '\')">🗳️ 투표하기</button>';
        }
        return (
          '<article class="cand-card' + (votedThis ? " voted" : "") + (leader ? " top" : "") + '">' +
            "<div>" +
              '<div class="cand-title-row"><h4>' + esc(c.title || "제목 없는 후보") + "</h4>" +
                (leader ? '<span class="badge badge-round">👑 현재 1위</span>' : "") +
              "</div>" +
              '<div class="cand-author"><span class="avatar sm">' + esc(initialOf(c.authorName)) + "</span> " + esc(c.authorName || "익명 작가") +
                '<span class="dot">·</span>' + esc(timeAgo(c.createdAt)) + "</div>" +
              '<div class="cand-body' + (expanded ? "" : " clamped") + '">' + esc(c.content) + "</div>" +
              '<button class="more-btn" type="button" onclick="RP.toggleCand(\'' + esc(param(c.id)) + '\')">' + (expanded ? "접기 ▲" : "전문 보기 ▼") + "</button>" +
            "</div>" +
            '<div class="vote-col">' +
              '<div class="vote-count">' + (c.voteCount || 0) + "<small>표</small></div>" +
              voteBtn +
            "</div>" +
          "</article>"
        );
      }).join("");
    }
    candidatesHtml =
      '<div class="candidates-head" id="candidates">' +
        '<h3>🗳️ 이번 라운드 후보 <span class="count">' + roundCands.length + "편</span></h3>" +
        '<button class="btn btn-ghost btn-sm" type="button" onclick="RP.openEditor(\'candidate\')">＋ 후보 제출 · 🖋 1펜</button>' +
      "</div>" +
      '<div class="cand-list">' + listHtml + "</div>";
  }

  /* --- side: progress card --- */
  let progressHtml = "";
  if (mode === "vote") {
    progressHtml =
      '<div class="side-card">' +
        "<h4>🏆 투표 채택방</h4>" +
        '<div class="sub">가장 많은 표를 받은 후보가 다음 챕터로 채택됩니다.</div>' +
        '<div class="kv"><span class="k">현재 라운드</span><span class="v gold">ROUND ' + round + "</span></div>" +
        '<div class="kv"><span class="k">채택된 챕터</span><span class="v">' + chapterCount + "장</span></div>" +
        '<div class="kv"><span class="k">참여 작가</span><span class="v">' + (r.participantCount || 0) + "명</span></div>" +
        '<div class="kv"><span class="k">라운드 마감</span><span class="v">' + (dl ? esc(fmtDate(dl.date)) : "—") + "</span></div>" +
        (dl ? '<div style="margin-top:12px"><span class="deadline-pill' + (dl.over ? " over" : "") + '">' + (dl.over ? "⏰ " : "⏳ ") + esc(dl.text) + "</span></div>" : "") +
      "</div>";
  } else {
    progressHtml =
      '<div class="side-card">' +
        "<h4>⚡ 선착순 턴제방</h4>" +
        '<div class="sub">다음 차례를 잡은 작가가 바로 이어 씁니다. 연속 작성은 금지!</div>' +
        '<div class="progress-track"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="progress-nums"><span>' + chapterCount + '장 진행</span><span>목표 ' + target + "장</span></div>" +
        '<div class="kv" style="margin-top:10px"><span class="k">마지막 작성자</span><span class="v">' + (r.lastWriterName ? esc(r.lastWriterName) : "—") + "</span></div>" +
        '<div class="kv"><span class="k">참여 작가</span><span class="v">' + (r.participantCount || 0) + "명</span></div>" +
      "</div>";
  }

  /* --- side: action card --- */
  let actionHtml = "";
  if (!open) {
    actionHtml =
      '<div class="side-card action-card">' +
        "<h4>🎉 완결된 이야기</h4>" +
        '<div class="hint">이 이야기는 완결되었습니다. 함께 써 내려간 모든 챕터를 자유롭게 읽어 보세요.</div>' +
        (canManage ? '<button class="btn btn-ghost btn-block btn-sm" type="button" onclick="RP.reopenRoom()">이야기 다시 열기</button>' : "") +
      "</div>";
  } else if (mode === "vote") {
    const submitBtn = '<button class="btn btn-gold btn-block" type="button" onclick="RP.openEditor(\'candidate\')">✍️ 후보 챕터 제출하기 · 🖋 1펜</button>';
    let voteHint = "";
    if (user && !myVote) voteHint = '<div class="hint good">아직 이번 라운드에 투표하지 않았어요. 아래 <strong>이번 라운드 후보</strong>에서 한 후보를 선택해 주세요.</div>';
    else if (user && myVote) voteHint = '<div class="hint good">✓ 이번 라운드 투표를 완료했습니다.</div>';
    actionHtml =
      '<div class="side-card action-card">' +
        "<h4>이번 라운드에 참여하기</h4>" +
        '<div class="sub">후보 제출과 투표로 이야기의 다음 장을 정해 보세요.</div>' +
        submitBtn +
        '<a class="btn btn-soft btn-block btn-sm" href="#candidates" onclick="event.preventDefault();RP.scrollToEl(\'candidates\')">🗳️ 후보 보기 · 투표하기 ↓</a>' +
        voteHint +
        (canManage
          ? '<button class="btn btn-ghost btn-block" style="margin-top:14px" type="button" onclick="RP.finalizeRound()">🏁 라운드 마감 — 최다 득표작 채택</button>' +
            '<div class="hint">라운드를 마감하면 1위 후보가 제' + nextIndex + '장으로 정식 연재되고, 새 라운드가 열립니다. 동률 시 먼저 제출된 후보가 우선됩니다.</div>'
          : '<div class="hint">라운드 마감은 방장' + (dl && dl.over ? "이 마감 시간 이후" : "") + " 할 수 있습니다." + (dl && dl.over ? " 마감 시간이 지났어요." : "") + "</div>") +
        '<div class="hint">후보 1편 제출에 🖋 1펜이 사용됩니다. 보유 펜: ' + (user ? currentPens() + "펜" : "로그인 후 확인") + "</div>" +
      "</div>";
  } else {
    // turn mode
    let turnBtn = "";
    let turnHint = "";
    if (!user) {
      turnBtn = '<button class="btn btn-gold btn-block" type="button" onclick="RP.openAuth(\'login\')">로그인 후 이어 쓰기 · 🖋 1펜</button>';
      turnHint = '<div class="hint">로그인하면 누구나 다음 차례를 잡을 수 있습니다. 신규 가입 시 환영 펜 2개를 드려요.</div>';
    } else if (r.lastWriterId === user.uid) {
      turnBtn = '<button class="btn btn-gold btn-block" type="button" disabled>✍️ 제' + nextIndex + "장 쓰기 · 🖋 1펜</button>";
      turnHint = '<div class="hint warn">연속 작성은 불가합니다. 다른 작가가 다음 챕터를 이어 쓸 때까지 잠시 기다려 주세요.</div>';
    } else {
      turnBtn = '<button class="btn btn-gold btn-block" type="button" onclick="RP.openEditor(\'turn\')">✍️ 제' + nextIndex + "장 쓰기 · 🖋 1펜</button>";
      turnHint = '<div class="hint">선착순으로 다음 차례를 가져갑니다. 챕터 1편 작성에 🖋 1펜이 사용됩니다. 보유 펜: ' + currentPens() + "펜</div>";
    }
    actionHtml =
      '<div class="side-card action-card">' +
        "<h4>다음 챕터를 이어 쓰세요</h4>" +
        '<div class="sub">' + (r.lastWriterName ? "마지막 작성자: " + esc(r.lastWriterName) + " · " : "") + "다음은 제" + nextIndex + "장입니다.</div>" +
        turnBtn + turnHint +
        (!user || r.lastWriterId === user.uid ? '<div class="hint">연속으로 두 번 쓸 수 없습니다. 다른 작가의 차례를 기다려 주세요.</div>' : "") +
        (canManage ? '<button class="btn btn-ghost btn-block btn-sm" style="margin-top:12px" type="button" onclick="RP.closeRoom()">이 이야기 완결 처리</button>' : "") +
      "</div>";
  }
  if (open && mode === "turn") {
    // bottom CTA in main column
  }

  let turnBottomCta = "";
  if (mode === "turn" && open) {
    const btnLabel = !user ? "로그인 후 이어 쓰기" : (r.lastWriterId === user.uid ? "연속 작성 불가 — 다른 작가의 차례 대기 중" : "✍️ 제" + nextIndex + "장 이어 쓰기 · 🖋 1펜");
    const disabled = !!(user && r.lastWriterId === user.uid);
    turnBottomCta =
      '<div class="chapter-sep">NEXT CHAPTER</div>' +
      '<div class="side-card action-card" style="margin-bottom:16px">' +
        "<h4>제" + nextIndex + "장을 기다리고 있습니다</h4>" +
        '<div class="sub">' + (r.lastWriterName ? "마지막 작성자 " + esc(r.lastWriterName) + " 다음 차례예요. " : "") + "펜을 들어 다음 문장을 이어 써 주세요.</div>" +
        (disabled
          ? '<button class="btn btn-gold btn-block" type="button" disabled>' + btnLabel + "</button>"
          : (user
              ? '<button class="btn btn-gold btn-block" type="button" onclick="RP.openEditor(\'turn\')">' + btnLabel + "</button>"
              : '<button class="btn btn-gold btn-block" type="button" onclick="RP.openAuth(\'login\')">' + btnLabel + "</button>")) +
      "</div>";
  }

  const statusBadge = open
    ? '<span class="badge badge-open">● 진행 중</span>'
    : '<span class="badge badge-closed">완결</span>';

  appEl.innerHTML =
    '<div class="view room-view">' +
      '<button class="back-link" type="button" onclick="RP.go(\'#/\')">← 이야기 서재로</button>' +
      '<div class="room-hero">' +
        '<div class="badges">' + modeBadge(mode) +
          '<span class="badge badge-genre">' + esc(r.genre || "기타") + "</span>" +
          statusBadge +
          (mode === "vote" && open ? '<span class="badge badge-round">ROUND ' + round + "</span>" : "") +
          (mode === "turn" ? '<span class="badge badge-round">' + chapterCount + " / " + target + "장</span>" : "") +
        "</div>" +
        "<h1>" + esc(r.title) + "</h1>" +
        '<p class="theme-line">“' + esc(r.theme) + "”</p>" +
        '<div class="room-meta-row">' +
          '<span class="who"><span class="avatar sm">' + esc(initialOf(r.ownerName)) + "</span> 방장 <strong>" + esc(r.ownerName || "익명") + "</strong></span>" +
          "<span>🗓 시작 <strong>" + esc(fmtDate(tsToDate(r.createdAt))) + "</strong></span>" +
          "<span>✍️ 챕터 <strong>" + chapterCount + "</strong></span>" +
          "<span>🖋 참여 작가 <strong>" + (r.participantCount || 0) + "</strong></span>" +
        "</div>" +
      "</div>" +
      '<div class="room-layout">' +
        '<div class="room-main">' +
          prologueHtml +
          '<div class="chapter-sep">STORY</div>' +
          chaptersHtml +
          turnBottomCta +
          candidatesHtml +
        "</div>" +
        '<aside class="room-side">' +
          progressHtml +
          actionHtml +
        "</aside>" +
      "</div>" +
    "</div>";
}

/* ============================================================
   ACTIONS — rooms (create / candidate / vote / finalize / turn)
   ============================================================ */
function requireSignIn() {
  if (state.user) return true;
  toast("로그인 후 참여할 수 있어요.", "");
  openAuth("login");
  return false;
}
function requirePen() {
  if (currentPens() < 1) {
    toast("펜이 부족해요. 후원하고 펜을 충전해 주세요.", "");
    openPen();
    return false;
  }
  return true;
}

function openCreateRoom() {
  if (!state.user) { openAuth("login", "새 이야기를 시작하려면 로그인이 필요합니다. 신규 가입 시 환영 펜 2개를 드려요."); return; }
  if (!state.userDoc) { toast("잠시 후 다시 시도해 주세요.", ""); return; }
  if (!requirePen()) return;
  const pens = currentPens();
  const overlay = openModal(
    '<div class="modal-kicker">New Story</div>' +
    '<h2 class="modal-title">✒️ 새 이야기 시작하기</h2>' +
    '<p class="modal-sub">당신이 방장이 되어 첫 장면을 엽니다. 다른 작가들이 다음 챕터를 이어 씁니다.</p>' +
    '<form id="create-room-form" autocomplete="off">' +
      '<div class="field"><label>릴레이 방식<span class="req">*</span></label>' +
        '<div class="mode-pick">' +
          '<button class="mode-option selected" type="button" data-mode="vote" onclick="RP.pickMode(this)"><div class="mo-title">🏆 투표 채택방</div><div class="mo-desc">후보를 받고 투표로 다음 챕터를 채택합니다.</div></button>' +
          '<button class="mode-option" type="button" data-mode="turn" onclick="RP.pickMode(this)"><div class="mo-title">⚡ 선착순 턴제방</div><div class="mo-desc">선착순으로 바로 다음 챕터를 이어 씁니다.</div></button>' +
        "</div>" +
      "</div>" +
      '<div class="field"><label for="cr-title">이야기 제목<span class="req">*</span></label>' +
        '<input id="cr-title" type="text" maxlength="40" placeholder="예: 밤 열두 시, 704호" required /></div>' +
      '<div class="field-row">' +
        '<div class="field"><label for="cr-genre">장르</label><select id="cr-genre">' +
          GENRES.map(function (g) { return '<option value="' + g + '">' + g + "</option>"; }).join("") +
        "</select></div>" +
        '<div class="field" id="cr-param-wrap"><label for="cr-param">라운드 마감 기간</label><select id="cr-param">' +
          ROUND_DAYS.map(function (d) { return '<option value="' + d + '"' + (d === 3 ? " selected" : "") + ">" + d + "일 후 마감</option>"; }).join("") +
        "</select></div>" +
      "</div>" +
      '<div class="field"><label for="cr-theme">한 줄 테마<span class="req">*</span></label>' +
        '<input id="cr-theme" type="text" maxlength="100" placeholder="예: 매일 밤 12시, 아무도 살지 않는 윗집에서 똑같은 소리가 들린다" required />' +
        '<div class="help"><span>이야기의 핵심 설정 한 줄</span><span id="cr-theme-count">0 / 100</span></div></div>' +
      '<div class="field"><label for="cr-prologue">프롤로그<span class="req">*</span></label>' +
        '<textarea id="cr-prologue" class="story-input" maxlength="2000" placeholder="이야기의 첫 장면을 적어 주세요. 프롤로그는 방의 첫 문장이 됩니다." required></textarea>' +
        '<div class="help"><span>최소 ' + MIN_CONTENT + '자 · 원고지처럼 문단을 나눠 보세요</span><span id="cr-prologue-count">0 / 2000</span></div></div>' +
      '<div class="cost-line"><span>이야기 개설 비용</span><span><strong>🖋 1펜</strong> · 보유 ' + pens + "펜 → " + (pens - 1) + "펜</span></div>" +
      '<div class="form-error" id="cr-error"></div>' +
      '<div class="modal-foot"><button class="btn btn-gold btn-block btn-lg" type="submit" id="cr-submit">이야기 시작하기 · 🖋 1펜 사용</button></div>' +
    "</form>",
    "wide"
  );
  const titleEl = overlay.querySelector("#cr-title");
  const themeEl = overlay.querySelector("#cr-theme");
  const proEl = overlay.querySelector("#cr-prologue");
  themeEl.addEventListener("input", function () { overlay.querySelector("#cr-theme-count").textContent = themeEl.value.length + " / 100"; });
  proEl.addEventListener("input", function () { overlay.querySelector("#cr-prologue-count").textContent = proEl.value.length + " / 2000"; });
  overlay.querySelector("#create-room-form").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    const errEl = overlay.querySelector("#cr-error");
    errEl.classList.remove("show");
    const modeBtn = overlay.querySelector(".mode-option.selected");
    const mode = modeBtn ? modeBtn.getAttribute("data-mode") : "vote";
    const title = titleEl.value.trim();
    const genre = overlay.querySelector("#cr-genre").value;
    const theme = themeEl.value.trim();
    const prologue = proEl.value.trim();
    const param = Number(overlay.querySelector("#cr-param").value);
    function fail(msg) { errEl.textContent = msg; errEl.classList.add("show"); }
    if (title.length < 2) return fail("제목을 2자 이상 입력해 주세요.");
    if (theme.length < 2) return fail("한 줄 테마를 입력해 주세요.");
    if (prologue.length < MIN_CONTENT) return fail("프롤로그는 " + MIN_CONTENT + "자 이상 적어 주세요.");
    if (state.busy) return;
    state.busy = true;
    const btn = overlay.querySelector("#cr-submit");
    btn.disabled = true;
    btn.textContent = "이야기를 엮는 중…";
    try {
      const roomId = await createRoom({ mode: mode, title: title, genre: genre, theme: theme, prologue: prologue, param: param });
      closeModal(overlay, false);
      toast("이야기가 시작되었습니다! 🖋 1펜이 사용되었어요.", "good");
      navigate("#/room/" + roomId);
    } catch (e) {
      console.error(e);
      fail(friendlyError(e));
      btn.disabled = false;
      btn.textContent = "이야기 시작하기 · 🖋 1펜 사용";
      if (e && e.message === "PEN_REQUIRED") { closeModal(overlay, false); openPen(); }
    } finally {
      state.busy = false;
    }
  });
}

async function createRoom(input) {
  const u = state.user;
  const userRef = doc(db, "users", u.uid);
  const roomRef = doc(collection(db, "rooms"));
  const name = currentName();
  const now = Date.now();
  const isVote = input.mode === "vote";
  await runTransaction(db, async function (tx) {
    const uSnap = await tx.get(userRef);
    const pens = uSnap.exists() ? (uSnap.data().pens || 0) : 0;
    if (pens < 1) throw new Error("PEN_REQUIRED");
    tx.set(roomRef, {
      title: input.title,
      genre: input.genre,
      theme: input.theme,
      prologue: input.prologue,
      mode: input.mode,
      ownerId: u.uid,
      ownerName: name,
      status: "open",
      round: 1,
      roundDurationDays: isVote ? input.param : null,
      roundDeadline: isVote ? Timestamp.fromDate(new Date(now + input.param * 86400000)) : null,
      targetChapters: isVote ? null : input.param,
      chapterCount: 0,
      participantCount: 1,
      writers: [u.uid],
      lastWriterId: null,
      lastWriterName: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    tx.update(userRef, { pens: pens - 1, updatedAt: serverTimestamp() });
  });
  return roomRef.id;
}

function openEditor(kind) {
  if (!requireSignIn()) return;
  if (!state.userDoc) { toast("잠시 후 다시 시도해 주세요.", ""); return; }
  if (!requirePen()) return;
  const r = state.room;
  if (!r) return;
  const pens = currentPens();
  const nextIndex = (r.chapterCount || 0) + 1;
  const isCand = kind === "candidate";
  state.editor = { kind: kind };
  const placeholder = isCand
    ? "다음 챕터가 될 장면을 써 주세요. " + MIN_CONTENT + "자 이상, 3,000자 이하."
    : "제" + nextIndex + "장의 이야기를 이어 써 주세요. 앞 챕터의 문장과 분위기를 이어받아 주세요.";
  const maxLen = isCand ? 3000 : 5000;
  const overlay = openModal(
    '<div class="modal-kicker">' + (isCand ? "ROUND " + (r.round || 1) + " · CANDIDATE" : "CHAPTER " + pad2(nextIndex) + " · NEXT TURN") + "</div>" +
    '<h2 class="modal-title">' + (isCand ? "🗳️ 후보 챕터 제출" : "✍️ 제" + nextIndex + "장 이어 쓰기") + "</h2>" +
    '<p class="modal-sub">' + (isCand
      ? "가장 많은 표를 받으면 제" + nextIndex + "장으로 정식 채택됩니다. 한 작가는 라운드마다 여러 후보를 낼 수 있으며, 후보 1편당 🖋 1펜이 사용됩니다."
      : "제출 즉시 이야기에 이어집니다. 연속 작성은 불가하며, 챕터 1편당 🖋 1펜이 사용됩니다.") + "</p>" +
    '<form id="editor-form" autocomplete="off">' +
      '<div class="field"><label for="ed-title">' + (isCand ? "후보 챕터 제목" : "챕터 제목 (선택)") + (isCand ? '<span class="req">*</span>' : "") + "</label>" +
        '<input id="ed-title" type="text" maxlength="50" placeholder="' + (isCand ? "예: 열쇠는 초인종 아래에 있었다" : "비워 두면 '제" + nextIndex + "장'으로 저장됩니다") + '" value="' + (isCand ? "" : esc("제" + nextIndex + "장")) + '" /></div>' +
      '<div class="field"><label for="ed-content">본문<span class="req">*</span></label>' +
        '<textarea id="ed-content" class="story-input" placeholder="' + esc(placeholder) + '" required></textarea>' +
        '<div class="help"><span>최소 ' + MIN_CONTENT + '자</span><span id="ed-count">0 / ' + maxLen + "</span></div></div>" +
      '<div class="cost-line"><span>사용될 펜</span><span><strong>🖋 1펜</strong> · 보유 ' + pens + "펜 → " + (pens - 1) + "펜</span></div>" +
      '<div class="form-error" id="ed-error"></div>' +
      '<div class="modal-foot"><button class="btn btn-gold btn-block btn-lg" type="submit" id="ed-submit">' + (isCand ? "후보 제출하기" : "제" + nextIndex + "장 이어 쓰기") + " · 🖋 1펜 사용</button></div>" +
    "</form>",
    "wide"
  );
  const contentEl = overlay.querySelector("#ed-content");
  const countEl = overlay.querySelector("#ed-count");
  contentEl.addEventListener("input", function () {
    const len = contentEl.value.trim().length;
    countEl.textContent = len + " / " + maxLen;
    countEl.className = len > maxLen ? "over" : "";
  });
  overlay.querySelector("#editor-form").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    const errEl = overlay.querySelector("#ed-error");
    errEl.classList.remove("show");
    const titleVal = overlay.querySelector("#ed-title").value.trim();
    const content = contentEl.value.trim();
    function fail(msg) { errEl.textContent = msg; errEl.classList.add("show"); }
    if (isCand && titleVal.length < 2) return fail("후보 챕터 제목을 입력해 주세요.");
    if (titleVal.length > 50) return fail("제목은 50자 이하로 적어 주세요.");
    if (content.length < MIN_CONTENT) return fail("본문은 " + MIN_CONTENT + "자 이상 적어 주세요.");
    if (content.length > maxLen) return fail("본문은 " + maxLen.toLocaleString() + "자 이하로 적어 주세요.");
    if (state.busy) return;
    state.busy = true;
    const btn = overlay.querySelector("#ed-submit");
    btn.disabled = true;
    btn.textContent = "펜을 들어 쓰는 중…";
    try {
      if (isCand) {
        await submitCandidate(titleVal, content);
        closeModal(overlay, false);
        toast("후보가 제출되었습니다! 🖋 1펜이 사용되었어요.", "good");
      } else {
        await appendTurn(titleVal, content);
        closeModal(overlay, false);
        toast("제" + nextIndex + "장이 이어졌습니다! 🖋 1펜이 사용되었어요.", "good");
      }
    } catch (e) {
      console.error(e);
      fail(friendlyError(e));
      btn.disabled = false;
      btn.textContent = isCand ? "후보 제출하기 · 🖋 1펜 사용" : "제" + nextIndex + "장 이어 쓰기 · 🖋 1펜 사용";
      if (e && e.message === "PEN_REQUIRED") { closeModal(overlay, false); openPen(); }
    } finally {
      state.busy = false;
    }
  });
  setTimeout(function () { try { overlay.querySelector("#ed-content").focus(); } catch (e) {} }, 60);
}

async function submitCandidate(title, content) {
  const u = state.user;
  const roomId = state.route.roomId;
  const roomRef = doc(db, "rooms", roomId);
  const userRef = doc(db, "users", u.uid);
  const candRef = doc(collection(db, "rooms", roomId, "candidates"));
  const name = currentName();
  await runTransaction(db, async function (tx) {
    const rSnap = await tx.get(roomRef);
    if (!rSnap.exists()) throw new Error("존재하지 않는 방입니다.");
    const r = rSnap.data();
    if (r.status !== "open") throw new Error("이미 마감된 방입니다.");
    if (r.mode !== "vote") throw new Error("투표 채택방에서만 후보를 제출할 수 있습니다.");
    const uSnap = await tx.get(userRef);
    const pens = uSnap.exists() ? (uSnap.data().pens || 0) : 0;
    if (pens < 1) throw new Error("PEN_REQUIRED");
    tx.set(candRef, {
      title: title,
      content: content,
      authorId: u.uid,
      authorName: name,
      round: r.round || 1,
      voteCount: 0,
      createdAt: serverTimestamp()
    });
    tx.update(userRef, { pens: pens - 1, updatedAt: serverTimestamp() });
  });
}

async function castVote(candidateId) {
  if (!requireSignIn()) return;
  const u = state.user;
  const roomId = state.route.roomId;
  const roomRef = doc(db, "rooms", roomId);
  const voteRef = doc(db, "rooms", roomId, "votes", u.uid);
  const candRef = doc(db, "rooms", roomId, "candidates", candidateId);
  const name = currentName();
  await runTransaction(db, async function (tx) {
    const rSnap = await tx.get(roomRef);
    const vSnap = await tx.get(voteRef);
    const cSnap = await tx.get(candRef);
    if (!rSnap.exists()) throw new Error("존재하지 않는 방입니다.");
    const r = rSnap.data();
    if (r.status !== "open") throw new Error("이미 마감된 방입니다.");
    if (r.mode !== "vote") throw new Error("투표 채택방에서만 투표할 수 있습니다.");
    if (vSnap.exists() && vSnap.data().round === (r.round || 1)) throw new Error("이미 이번 라운드에 투표하셨습니다.");
    if (!cSnap.exists()) throw new Error("후보를 찾을 수 없습니다.");
    if ((cSnap.data().round || 1) !== (r.round || 1)) throw new Error("이번 라운드의 후보가 아닙니다.");
    tx.set(voteRef, { round: r.round || 1, candidateId: candidateId, voterName: name, createdAt: serverTimestamp() });
    tx.update(candRef, { voteCount: (cSnap.data().voteCount || 0) + 1 });
  });
}

async function finalizeRound() {
  const r = state.room;
  if (!r) return;
  const roomId = r.id;
  const round = r.round || 1;
  const list = state.candidates
    .filter(function (c) { return (c.round || 1) === round; })
    .slice()
    .sort(function (a, b) {
      const dv = (b.voteCount || 0) - (a.voteCount || 0);
      if (dv !== 0) return dv;
      return tsMs(a.createdAt) - tsMs(b.createdAt);
    });
  if (!list.length) { toast("채택할 후보가 없어요. 먼저 후보를 기다려 주세요.", "error"); return; }
  const top = list[0];
  const nextIndex = (r.chapterCount || 0) + 1;
  const ok = await confirmDialog(
    "라운드 마감 · 최다 득표작 채택",
    "가장 많은 표를 받은 「" + (top.title || "제목 없는 후보") + "」 (" + (top.voteCount || 0) + "표)이(가) 제" + nextIndex + "장으로 정식 채택됩니다.\n동률일 경우 먼저 제출된 후보가 우선됩니다.\n마감 후 새 라운드가 열립니다.",
    "채택하고 다음 라운드 열기"
  );
  if (!ok) return;
  const roomRef = doc(db, "rooms", roomId);
  const chapterRef = doc(collection(db, "rooms", roomId, "chapters"));
  const days = r.roundDurationDays || 3;
  const nextDeadline = Timestamp.fromDate(new Date(Date.now() + days * 86400000));
  // distinct authors union for participantCount / writers
  const authorSet = {};
  (r.writers || []).forEach(function (w) { authorSet[w] = true; });
  state.candidates.forEach(function (c) { if (c.authorId) authorSet[c.authorId] = true; });
  if (r.ownerId) authorSet[r.ownerId] = true;
  const writers = Object.keys(authorSet);
  try {
    await runTransaction(db, async function (tx) {
      const rSnap = await tx.get(roomRef);
      if (!rSnap.exists()) throw new Error("존재하지 않는 방입니다.");
      const rNow = rSnap.data();
      if ((rNow.round || 1) !== round) throw new Error("이미 다음 라운드가 시작되었습니다.");
      if (rNow.status !== "open") throw new Error("마감된 방입니다.");
      const idx = (rNow.chapterCount || 0) + 1;
      tx.set(chapterRef, {
        index: idx,
        round: round,
        title: top.title || ("제" + idx + "장"),
        content: top.content,
        authorId: top.authorId,
        authorName: top.authorName,
        source: "vote",
        candidateId: top.id,
        votes: top.voteCount || 0,
        createdAt: serverTimestamp()
      });
      tx.update(roomRef, {
        round: round + 1,
        chapterCount: idx,
        roundDeadline: nextDeadline,
        lastAdopted: { candidateId: top.id, title: top.title || ("제" + idx + "장"), authorName: top.authorName || "익명 작가", votes: top.voteCount || 0, round: round, chapterIndex: idx },
        writers: writers,
        participantCount: writers.length,
        updatedAt: serverTimestamp()
      });
    });
    toast("라운드 마감 완료! 🏆 「" + (top.title || "후보") + "」이(가) 제" + nextIndex + "장으로 채택되었어요.", "good");
  } catch (e) {
    console.error(e);
    toast(friendlyError(e), "error");
  }
}

async function appendTurn(title, content) {
  const u = state.user;
  const roomId = state.route.roomId;
  const roomRef = doc(db, "rooms", roomId);
  const userRef = doc(db, "users", u.uid);
  const chapterRef = doc(collection(db, "rooms", roomId, "chapters"));
  const name = currentName();
  await runTransaction(db, async function (tx) {
    const rSnap = await tx.get(roomRef);
    if (!rSnap.exists()) throw new Error("존재하지 않는 방입니다.");
    const r = rSnap.data();
    if (r.status !== "open") throw new Error("이미 완결된 이야기입니다.");
    if (r.mode !== "turn") throw new Error("선착순 턴제방에서만 챕터를 이어 쓸 수 있습니다.");
    if (r.lastWriterId === u.uid) throw new Error("연속 작성은 불가합니다. 다른 작가의 차례를 기다려 주세요.");
    const uSnap = await tx.get(userRef);
    const pens = uSnap.exists() ? (uSnap.data().pens || 0) : 0;
    if (pens < 1) throw new Error("PEN_REQUIRED");
    const nextIndex = (r.chapterCount || 0) + 1;
    const target = r.targetChapters || 999;
    const willClose = nextIndex >= target;
    const already = (r.writers || []).indexOf(u.uid) !== -1;
    tx.set(chapterRef, {
      index: nextIndex,
      round: r.round || 1,
      title: title || ("제" + nextIndex + "장"),
      content: content,
      authorId: u.uid,
      authorName: name,
      source: "turn",
      createdAt: serverTimestamp()
    });
    tx.update(roomRef, {
      chapterCount: nextIndex,
      lastWriterId: u.uid,
      lastWriterName: name,
      writers: arrayUnion(u.uid),
      participantCount: (r.participantCount || 0) + (already ? 0 : 1),
      status: willClose ? "closed" : "open",
      updatedAt: serverTimestamp()
    });
    tx.update(userRef, { pens: pens - 1, updatedAt: serverTimestamp() });
  });
}

async function closeRoom() {
  const r = state.room;
  if (!r) return;
  const ok = await confirmDialog("이야기 완결 처리", "이 이야기를 완결 상태로 마감합니다. 이후에는 새 챕터를 쓸 수 없으며, 완성된 이야기로 서재에 표시됩니다.\n(언제든 다시 열 수 있습니다.)", "완결 처리하기");
  if (!ok) return;
  try {
    await updateDoc(doc(db, "rooms", r.id), { status: "closed", updatedAt: serverTimestamp() });
    toast("이야기가 완결 처리되었습니다. 🎉", "good");
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}

async function reopenRoom() {
  const r = state.room;
  if (!r) return;
  const patch = { status: "open", updatedAt: serverTimestamp() };
  if (r.mode === "vote") {
    const d = tsToDate(r.roundDeadline);
    if (!d || d.getTime() <= Date.now()) {
      const days = r.roundDurationDays || 3;
      patch.roundDeadline = Timestamp.fromDate(new Date(Date.now() + days * 86400000));
    }
  } else {
    const target = r.targetChapters || 8;
    if ((r.chapterCount || 0) >= target) patch.targetChapters = (r.chapterCount || 0) + 2;
  }
  try {
    await updateDoc(doc(db, "rooms", r.id), patch);
    toast("이야기를 다시 열었습니다.", "good");
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}

function toggleCand(candId) {
  state.expanded[candId] = !state.expanded[candId];
  renderRoom();
}

/* ============================================================
   AUTH
   ============================================================ */
let authModalEl = null;
function openAuth(tab, notice) {
  state.authTab = tab === "signup" ? "signup" : "login";
  authModalEl = openModal(
    '<div class="modal-kicker">Welcome to RELAY PEN</div>' +
    '<h2 class="modal-title">🖋️ 작가로 참여하기</h2>' +
    '<p class="modal-sub" id="auth-notice">' + esc(notice || "이야기 읽기는 로그인 없이도 100% 무료입니다. 후보 제출 · 투표 · 챕터 작성에는 로그인이 필요해요. 신규 가입 시 환영 펜 🖋 2개를 드립니다.") + "</p>" +
    '<div class="auth-tabs">' +
      '<button class="auth-tab" type="button" data-auth-tab="login" onclick="RP.switchAuthTab(\'login\')">로그인</button>' +
      '<button class="auth-tab" type="button" data-auth-tab="signup" onclick="RP.switchAuthTab(\'signup\')">회원가입</button>' +
    "</div>" +
    '<button class="btn-google" type="button" id="auth-google">' +
      '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>' +
      "<span>Google 계정으로 계속하기</span></button>" +
    '<div class="or-divider">또는 이메일로</div>' +
    '<form id="auth-form" autocomplete="on" novalidate>' +
      '<div class="field" id="auth-nickname-field"><label for="au-nick">필명 (작가 이름)<span class=\"req\">*</span></label>' +
        '<input id="au-nick" type="text" maxlength="16" placeholder="이야기에 표시될 이름 (예: 밤의 기록자)" /></div>' +
      '<div class="field"><label for="au-email">이메일</label>' +
        '<input id="au-email" type="email" autocomplete="email" placeholder="you@example.com" required /></div>' +
      '<div class="field"><label for="au-pw">비밀번호</label>' +
        '<input id="au-pw" type="password" autocomplete="current-password" placeholder="6자 이상" required /></div>' +
      '<div class="form-error" id="au-error"></div>' +
      '<div class="form-success" id="au-success"></div>' +
      '<button class="btn btn-gold btn-block btn-lg" type="submit" id="au-submit">로그인</button>' +
    "</form>" +
    '<div class="auth-foot">' +
      '<button class="link-btn" type="button" id="au-reset">비밀번호를 잊으셨나요?</button>' +
      '<span style="margin:0 8px;opacity:.4">·</span>' +
      '<button class="link-btn" type="button" onclick="RP.closeTop()">비회원으로 둘러보기</button>' +
    "</div>"
  );
  syncAuthModal();
  authModalEl.querySelector("#auth-google").addEventListener("click", doGoogleLogin);
  authModalEl.querySelector("#auth-form").addEventListener("submit", onAuthSubmit);
  authModalEl.querySelector("#au-reset").addEventListener("click", onPasswordReset);
}
function syncAuthModal() {
  if (!authModalEl) return;
  const isSignup = state.authTab === "signup";
  authModalEl.querySelectorAll("[data-auth-tab]").forEach(function (b) {
    b.classList.toggle("active", b.getAttribute("data-auth-tab") === state.authTab);
  });
  authModalEl.querySelector("#auth-nickname-field").style.display = isSignup ? "" : "none";
  authModalEl.querySelector("#au-submit").textContent = isSignup ? "가입하고 환영 펜 2개 받기" : "로그인";
  const pw = authModalEl.querySelector("#au-pw");
  pw.setAttribute("autocomplete", isSignup ? "new-password" : "current-password");
  authModalEl.querySelector("#au-error").classList.remove("show");
  authModalEl.querySelector("#au-success").classList.remove("show");
}
function switchAuthTab(tab) {
  state.authTab = tab;
  syncAuthModal();
}
function authErr(msg) {
  const el = authModalEl && authModalEl.querySelector("#au-error");
  if (!el) { toast(msg, "error"); return; }
  el.textContent = msg; el.classList.add("show");
  authModalEl.querySelector("#au-success").classList.remove("show");
}
function authOk(msg) {
  const el = authModalEl && authModalEl.querySelector("#au-success");
  if (!el) { toast(msg, "good"); return; }
  el.textContent = msg; el.classList.add("show");
  authModalEl.querySelector("#au-error").classList.remove("show");
}
async function onAuthSubmit(ev) {
  ev.preventDefault();
  if (!authModalEl) return;
  const isSignup = state.authTab === "signup";
  const nick = authModalEl.querySelector("#au-nick").value.trim();
  const email = authModalEl.querySelector("#au-email").value.trim();
  const pw = authModalEl.querySelector("#au-pw").value;
  if (isSignup && nick.length < 2) return authErr("필명을 2자 이상 입력해 주세요.");
  if (!email || email.indexOf("@") === -1) return authErr("이메일을 올바르게 입력해 주세요.");
  if (pw.length < 6) return authErr("비밀번호는 6자 이상이어야 합니다.");
  const btn = authModalEl.querySelector("#au-submit");
  btn.disabled = true;
  const oldLabel = btn.textContent;
  btn.textContent = isSignup ? "계정을 만드는 중…" : "로그인 중…";
  try {
    if (isSignup) {
      state.pendingNickname = nick;
      const cred = await createUserWithEmailAndPassword(auth, email, pw);
      try { await updateProfile(cred.user, { displayName: nick }); } catch (e) { console.warn(e); }
      toast("회원가입 완료! 환영 펜 🖋 2개가 지급되었습니다.", "good");
    } else {
      await signInWithEmailAndPassword(auth, email, pw);
      toast(currentName() + " 작가님, 환영합니다.", "good");
    }
    closeModal(authModalEl, false);
    authModalEl = null;
  } catch (e) {
    console.error(e);
    state.pendingNickname = null;
    authErr(friendlyError(e));
    btn.disabled = false;
    btn.textContent = oldLabel;
  }
}
async function doGoogleLogin() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const btn = authModalEl && authModalEl.querySelector("#auth-google");
    if (btn) btn.disabled = true;
    await signInWithPopup(auth, provider);
    toast(currentName() + " 작가님, 환영합니다.", "good");
    if (authModalEl) { closeModal(authModalEl, false); authModalEl = null; }
  } catch (e) {
    console.warn("google popup", e);
    const code = e && e.code;
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-environment" || code === "auth/cancelled-popup-request") {
      try { await signInWithRedirect(auth, provider); return; } catch (e2) { console.error(e2); }
    }
    if (code !== "auth/popup-closed-by-user") authErr(friendlyError(e));
    if (authModalEl) { const btn = authModalEl.querySelector("#auth-google"); if (btn) btn.disabled = false; }
  }
}
async function onPasswordReset() {
  if (!authModalEl) return;
  const email = authModalEl.querySelector("#au-email").value.trim();
  if (!email || email.indexOf("@") === -1) return authErr("비밀번호를 재설정할 이메일을 먼저 입력해 주세요.");
  try {
    await sendPasswordResetEmail(auth, email);
    authOk("비밀번호 재설정 메일을 " + email + "로 보냈습니다. 메일함을 확인해 주세요.");
  } catch (e) {
    authErr(friendlyError(e));
  }
}
async function logout() {
  try {
    await signOut(auth);
    toast("로그아웃되었습니다.", "");
    modalStack.slice().forEach(function (m) { closeModal(m, false); });
    authModalEl = null;
    if (state.route.name === "admin") navigate("#/");
  } catch (e) { toast(friendlyError(e), "error"); }
}

/* ============================================================
   PEN / DONATION MODAL
   ============================================================ */
let penModalEl = null;
function tierPriceFmt(t) { return t.price.toLocaleString("ko-KR") + "원"; }
function openPen() {
  state.penTier = 1;
  penModalEl = openModal('<div id="pen-modal-body"></div>', "wide");
  renderPenModalBody();
}
function donationView() {
  const d = state.donation || {};
  const bankName = (d.bankName || "").trim();
  const acct = (d.accountNumber || "").trim();
  const holder = (d.accountHolder || "").trim();
  const configured = !!(bankName && acct && bankName.indexOf("입력") === -1);
  return { configured: configured, bankName: bankName, acct: acct, holder: holder, notice: d.notice || "" };
}
function requestRowHtml(q) {
  const statusMap = { pending: ["대기 중", "status-pending"], approved: ["지급 완료", "status-approved"], rejected: ["거절됨", "status-rejected"] };
  const st = statusMap[q.status] || statusMap.pending;
  return (
    '<div class="req-row"><div><div class="r-info">' + esc(q.tierLabel || "후원") + " · " + (q.pens || 0) + "펜 · " + Number(q.amount || q.tierPrice || 0).toLocaleString("ko-KR") + '원</div><div class="r-sub">' + esc(timeAgo(q.createdAt)) + "</div></div>" +
    '<span class="status-chip ' + st[1] + '">' + st[0] + "</span></div>"
  );
}
function renderPenModalBody() {
  if (!penModalEl) return;
  const body = penModalEl.querySelector("#pen-modal-body");
  if (!body) return;
  const dv = donationView();
  const signedIn = !!state.user;
  const pens = signedIn ? currentPens() : 0;
  const tier = TIERS[state.penTier] || TIERS[1];
  const bankHtml = dv.configured
    ? '<div class="bank-box"><div class="bk-title">DONATION ACCOUNT · 후원 계좌</div><div class="acct">' + esc(dv.bankName) + " " + esc(dv.acct) + '</div><div class="acct-holder">예금주 ' + esc(dv.holder || "-") + "</div>" +
      (dv.notice ? '<div class="bk-note">' + esc(dv.notice) + "</div>" : "") + "</div>"
    : '<div class="bank-box placeholder"><div class="bk-title">DONATION ACCOUNT · 후원 계좌</div><div class="acct">입금 계좌는 관리자 설정에서 입력</div><div class="bk-note">마스터가 계좌 정보를 입력하면 이곳에 바로 표시됩니다.</div></div>';
  const myReqHtml = signedIn && state.myRequests.length
    ? '<div class="my-requests"><h5>내 후원 내역</h5>' + state.myRequests.map(requestRowHtml).join("") + "</div>"
    : "";
  body.innerHTML =
    '<div class="modal-kicker">Support &amp; Pens</div>' +
    '<h2 class="modal-title">🖋 펜 충전 &amp; 후원</h2>' +
    '<p class="modal-sub">RELAY PEN의 모든 이야기 읽기는 무료입니다. 후보 제출 · 투표 · 챕터 작성 · 방 개설에 펜 1개가 사용됩니다.</p>' +
    '<div class="pen-balance"><div><div class="lbl">' + (signedIn ? esc(currentName()) + " 작가님의 보유 펜" : "로그인하면 보유 펜을 확인할 수 있어요") + '</div><div class="val">' + PEN_SVG + "<span>" + (signedIn ? pens : "—") + "</span></div></div>" +
      (signedIn ? '<span class="badge badge-round">🖋 PEN</span>' : '<button class="btn btn-ghost btn-sm" type="button" onclick="RP.openAuth(\'login\')">로그인</button>') + "</div>" +
    bankHtml +
    '<div class="field" style="margin-bottom:8px"><label>후원 티어 선택</label></div>' +
    '<div class="tier-grid">' +
      TIERS.map(function (t, i) {
        return '<button class="tier' + (i === state.penTier ? " selected" : "") + '" type="button" onclick="RP.pickTier(' + i + ')">' +
          (t.best ? '<span class="t-best">추천 ⭐</span>' : "") +
          '<div class="t-lbl">' + esc(t.label) + '</div><div class="t-pens">펜 ' + t.pens + '개</div><div class="t-price">' + tierPriceFmt(t) + "</div></button>";
      }).join("") +
    "</div>" +
    '<form id="pen-form" autocomplete="off">' +
      '<div class="field"><label for="pen-depositor">입금자명<span class="req">*</span></label><input id="pen-depositor" type="text" maxlength="30" placeholder="통장에 표시될 입금자명" /></div>' +
      '<div class="field"><label for="pen-memo">메모 (선택)</label><input id="pen-memo" type="text" maxlength="120" placeholder="예: 펜 충전 부탁드립니다" /></div>' +
      '<div class="cost-line"><span>선택한 후원</span><span><strong>' + tierPriceFmt(tier) + " → 펜 " + tier.pens + "개</strong></span></div>" +
      '<div class="form-error" id="pen-error"></div>' +
      '<div class="modal-foot">' +
        (signedIn
          ? '<button class="btn btn-gold btn-block btn-lg" type="submit" id="pen-submit">후원 신청하기 · ' + tierPriceFmt(tier) + " → 펜 " + tier.pens + "개</button>"
          : '<button class="btn btn-gold btn-block btn-lg" type="button" onclick="RP.openAuth(\'login\')">로그인 후 후원 신청하기</button>') +
      "</div>" +
      '<div class="hint" style="font-size:12px;color:var(--muted);margin-top:10px;line-height:1.65;text-align:center">' +
        (dv.configured ? "위 계좌로 선택한 금액을 입금한 뒤 신청해 주세요. " : "계좌 정보가 설정되면 여기에 표시됩니다. ") +
        "마스터가 입금을 확인하면 <strong style=\"color:var(--gold-bright)\">펜이 즉시 지급</strong>됩니다.</div>" +
    "</form>" + myReqHtml;
  const form = body.querySelector("#pen-form");
  if (form) form.addEventListener("submit", onSubmitPenRequest);
}
function pickTier(i) {
  state.penTier = i;
  renderPenModalBody();
}
async function onSubmitPenRequest(ev) {
  ev.preventDefault();
  if (!state.user) { openAuth("login"); return; }
  const depositorName = $("pen-depositor").value.trim();
  const memo = $("pen-memo").value.trim();
  const errEl = $("pen-error");
  errEl.classList.remove("show");
  if (depositorName.length < 2) { errEl.textContent = "입금자명을 2자 이상 입력해 주세요."; errEl.classList.add("show"); return; }
  const tier = TIERS[state.penTier] || TIERS[1];
  const btn = $("pen-submit");
  btn.disabled = true;
  btn.textContent = "신청을 접수하는 중…";
  try {
    await addDoc(collection(db, "pen_requests"), {
      uid: state.user.uid,
      userEmail: state.user.email || "",
      userName: currentName(),
      depositorName: depositorName,
      memo: memo,
      tierLabel: tier.label,
      tierPrice: tier.price,
      amount: tier.price,
      pens: tier.pens,
      status: "pending",
      createdAt: serverTimestamp()
    });
    toast("후원 신청이 접수되었습니다. 입금 확인 후 펜이 지급됩니다.", "good");
    renderPenModalBody();
  } catch (e) {
    console.error(e);
    errEl.textContent = friendlyError(e);
    errEl.classList.add("show");
    btn.disabled = false;
    btn.textContent = "후원 신청하기 · " + tierPriceFmt(tier) + " → 펜 " + tier.pens + "개";
  }
}

/* ============================================================
   PROFILE MODAL
   ============================================================ */
function openProfile() {
  if (!state.user) { openAuth("login"); return; }
  const u = state.user;
  const doc = state.userDoc || {};
  const admin = isAdminUser();
  const myReqHtml = state.myRequests.length
    ? state.myRequests.map(requestRowHtml).join("")
    : '<div style="color:var(--muted);font-size:12.5px">아직 후원 내역이 없습니다.</div>';
  const overlay = openModal(
    '<div class="modal-kicker">My Desk</div>' +
    '<h2 class="modal-title">내 정보</h2>' +
    '<div class="profile-head">' +
      '<span class="avatar lg">' + avatarInner(state.user) + "</span>" +
      "<div><div class=\"p-name\">" + esc(currentName()) + (admin ? ' <span class="badge badge-round" style="vertical-align:middle">👑 마스터</span>' : "") + '</div><div class="p-email">' + esc(u.email || "") + "</div></div>" +
    "</div>" +
    '<div class="pen-balance"><div><div class="lbl">보유 펜</div><div class="val">' + PEN_SVG + "<span>" + currentPens() + '</span></div></div><button class="btn btn-gold btn-sm" type="button" onclick="RP.openPen()">＋ 펜 충전</button></div>' +
    '<div class="field"><label for="pf-nick">필명 (작가 이름)</label><input id="pf-nick" type="text" maxlength="16" value="' + esc(currentName()) + '" /><div class="help"><span>이야기에 표시되는 이름입니다.</span></div></div>' +
    '<div class="form-error" id="pf-error"></div>' +
    '<button class="btn btn-soft btn-block" type="button" id="pf-save">필명 저장</button>' +
    '<div class="my-requests"><h5>내 후원 내역</h5>' + myReqHtml + "</div>" +
    '<div class="profile-actions">' +
      (admin ? '<button class="btn btn-ghost btn-block" type="button" onclick="RP.goAdminFromModal()">🛠 마스터 관리자 패널 열기</button>' : "") +
      '<button class="btn btn-danger btn-block" type="button" onclick="RP.logout()">로그아웃</button>' +
    "</div>"
  );
  overlay.querySelector("#pf-save").addEventListener("click", async function () {
    const nick = overlay.querySelector("#pf-nick").value.trim();
    const errEl = overlay.querySelector("#pf-error");
    errEl.classList.remove("show");
    if (nick.length < 2) { errEl.textContent = "필명을 2자 이상 입력해 주세요."; errEl.classList.add("show"); return; }
    try {
      await updateDoc(doc(db, "users", state.user.uid), { displayName: nick, updatedAt: serverTimestamp() });
      try { await updateProfile(auth.currentUser, { displayName: nick }); } catch (e) {}
      toast("필명이 '" + nick + "'(으)로 저장되었습니다.", "good");
      closeModal(overlay, false);
    } catch (e) {
      console.error(e);
      errEl.textContent = friendlyError(e); errEl.classList.add("show");
    }
  });
}
function goAdminFromModal() {
  modalStack.slice().forEach(function (m) { closeModal(m, false); });
  authModalEl = null; penModalEl = null;
  navigate("#/admin");
}

/* ============================================================
   ADMIN PANEL
   ============================================================ */
function mountAdmin() {
  state.adminTab = state.adminTab || "requests";
  state.adminExpandedRoom = null;
  state.adminRoomDetail = null;
  if (!isAdminUser()) { renderAdmin(); return; }
  if (!state.adminSub) {
    state.adminSub = onSnapshot(collection(db, "pen_requests"), function (snap) {
      state.requests = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })
        .sort(function (a, b) { return tsMs(b.createdAt) - tsMs(a.createdAt); });
      if (state.route.name === "admin") renderAdmin();
    }, function (err) {
      console.warn("pen_requests snapshot", err);
      state.requests = [];
      if (state.route.name === "admin") renderAdmin();
    });
    subs.route.push(function () { if (state.adminSub) { state.adminSub(); state.adminSub = null; } });
  }
  renderAdmin();
}
function setAdminTab(tab) {
  state.adminTab = tab;
  renderAdmin();
}
function renderAdmin() {
  if (state.route.name !== "admin") return;
  const appEl = $("app");
  if (!isAdminUser()) {
    appEl.innerHTML =
      '<div class="view admin-view"><button class="back-link" type="button" onclick="RP.go(\'#/\')">← 서재로 돌아가기</button>' +
      '<div class="empty-state"><div class="big">🔒</div><h4>마스터 전용 페이지입니다</h4><p>관리자 권한이 있는 계정(' + esc(ADMIN_EMAILS.join(", ")) + ')으로 Google 로그인해 주세요.</p>' +
      (state.user ? "" : '<button class="btn btn-gold" type="button" onclick="RP.openAuth(\'login\')">로그인</button>') + "</div></div>";
    return;
  }
  const tab = state.adminTab;
  const reqs = state.requests || [];
  const pending = reqs.filter(function (q) { return q.status === "pending"; });
  const processed = reqs.filter(function (q) { return q.status !== "pending"; });

  let tabHtml = "";
  if (tab === "requests") {
    function card(q, isPending) {
      const statusMap = { pending: ["대기 중", "status-pending"], approved: ["지급 완료", "status-approved"], rejected: ["거절됨", "status-rejected"] };
      const st = statusMap[q.status] || statusMap.pending;
      return (
        '<div class="req-card' + (isPending ? " pending" : "") + '">' +
          '<div class="rc-top"><span class="rc-who">' + esc(q.depositorName || q.userName || "이름 없음") + "<small>" + esc(q.userEmail || "") + "</small></span>" +
          '<span class="status-chip ' + st[1] + '">' + st[0] + "</span></div>" +
          '<div class="rc-lines">' +
            '<div><span class="k">티어</span>' + esc(q.tierLabel || "-") + " · 펜 " + (q.pens || 0) + "개</div>" +
            '<div><span class="k">금액</span>' + Number(q.amount || q.tierPrice || 0).toLocaleString("ko-KR") + "원</div>" +
            '<div><span class="k">신청자</span>' + esc(q.userName || "-") + "</div>" +
            '<div><span class="k">요청 ID</span>' + esc(q.id.slice(0, 8)) + "…</div>" +
          "</div>" +
          (q.memo ? '<div class="rc-memo">📝 ' + esc(q.memo) + "</div>" : "") +
          (isPending
            ? '<div class="rc-actions"><button class="btn btn-gold btn-sm" type="button" onclick="RP.approveRequest(\'' + esc(param(q.id)) + '\')">✅ 승인 및 펜 지급</button>' +
              '<button class="btn btn-danger btn-sm" type="button" onclick="RP.rejectRequest(\'' + esc(param(q.id)) + '\')">거절</button></div>'
            : '<div class="rc-time">처리: ' + esc(q.processedBy || "-") + " · " + esc(fmtDate(tsToDate(q.processedAt))) + "</div>") +
          '<div class="rc-time">신청: ' + esc(fmtDate(tsToDate(q.createdAt))) + " (" + esc(timeAgo(q.createdAt)) + ")</div>" +
        "</div>"
      );
    }
    tabHtml =
      '<div class="admin-grid">' +
        '<div class="admin-col"><h3>대기 중인 후원 요청 <span class="cnt">' + pending.length + "</span></h3>" +
          (pending.length ? pending.map(function (q) { return card(q, true); }).join("") : '<div class="empty-state" style="padding:34px 20px"><div class="big">☕</div><h4>대기 중인 요청이 없어요</h4><p>새 후원 신청이 들어오면 이곳에 실시간으로 표시됩니다.</p></div>') +
        "</div>" +
        '<div class="admin-col"><h3>처리 완료 내역 <span class="cnt">' + processed.length + "</span></h3>" +
          (processed.length ? processed.map(function (q) { return card(q, false); }).join("") : '<div class="empty-state" style="padding:34px 20px"><h4>아직 처리 내역이 없습니다</h4><p>승인 또는 거절한 요청이 이곳에 기록됩니다.</p></div>') +
        "</div>" +
      "</div>";
  } else if (tab === "settings") {
    const d = state.donation || {};
    tabHtml =
      '<form id="admin-settings-form" class="admin-col" style="max-width:620px" autocomplete="off">' +
        '<h3>후원 계좌 · 안내 설정 <span class="cnt">settings/donation</span></h3>' +
        '<div class="field-row">' +
          '<div class="field"><label for="st-bank">은행명</label><input id="st-bank" type="text" maxlength="30" value="' + esc(d.bankName && d.bankName.indexOf("입력") === -1 ? d.bankName : "") + '" placeholder="예: 카카오뱅크" /></div>' +
          '<div class="field"><label for="st-holder">예금주</label><input id="st-holder" type="text" maxlength="30" value="' + esc(d.accountHolder && d.accountHolder !== "-" ? d.accountHolder : "") + '" placeholder="예: 홍길동" /></div>' +
        "</div>" +
        '<div class="field"><label for="st-acct">계좌번호</label><input id="st-acct" type="text" maxlength="40" value="' + esc(d.accountNumber && d.accountNumber !== "-" ? d.accountNumber : "") + '" placeholder="예: 3333-00-0000000" /></div>' +
        '<div class="field"><label for="st-notice">안내 문구</label><textarea id="st-notice" maxlength="300" placeholder="예: 입금자명과 신청서 이름이 다르면 지급이 늦어질 수 있어요.">' + esc(d.notice || "") + "</textarea></div>" +
        '<div class="form-error" id="st-error"></div>' +
        '<div class="form-success" id="st-success"></div>' +
        '<button class="btn btn-gold btn-lg" type="submit">계좌 정보 저장하기</button>' +
        '<div style="font-size:12.5px;color:var(--muted);margin-top:12px;line-height:1.7">저장하면 후원 모달의 계좌 안내에 즉시 반영됩니다. 후원 티어는 1,000원=펜 3개 · 3,000원=펜 10개 · 5,000원=펜 20개로 고정되어 있습니다.</div>' +
      "</form>";
  } else {
    // rooms moderation
    const rooms = state.rooms || [];
    const rows = rooms.map(function (r) {
      const expanded = state.adminExpandedRoom === r.id;
      let detailHtml = "";
      if (expanded && state.adminRoomDetail && state.adminRoomDetail.roomId === r.id) {
        const det = state.adminRoomDetail;
        detailHtml =
          '<div class="admin-chapter-list">' +
            (det.chapters.length
              ? det.chapters.map(function (c) {
                  return '<div class="acl-row"><span class="acl-title">제' + (c.index || "?") + "장 · " + esc(c.title || "-") + " — " + esc(c.authorName || "-") + "</span>" +
                    '<button class="btn btn-danger btn-sm" type="button" onclick="RP.adminDeleteChapter(\'' + esc(param(r.id)) + "','" + esc(param(c.id)) + '\')">삭제</button></div>';
                }).join("")
              : '<div class="acl-row">저장된 챕터가 없습니다.</div>') +
            (det.candidates.length
              ? det.candidates.map(function (c) {
                  return '<div class="acl-row"><span class="acl-title">R' + (c.round || 1) + " · " + esc(c.title || "-") + " — " + esc(c.authorName || "-") + " (" + (c.voteCount || 0) + "표)</span>" +
                    '<button class="btn btn-danger btn-sm" type="button" onclick="RP.adminDeleteCandidate(\'' + esc(param(r.id)) + "','" + esc(param(c.id)) + '\')">삭제</button></div>';
                }).join("")
              : '<div class="acl-row">등록된 후보가 없습니다.</div>') +
          "</div>";
      }
      return (
        '<div class="admin-room-row">' +
          '<div class="ar-info">' +
            '<div class="ar-title">' + esc(r.title) + "</div>" +
            '<div class="ar-meta">' + modeBadge(r.mode) + '<span class="badge badge-genre">' + esc(r.genre || "-") + "</span>" +
              (r.status === "open" ? '<span class="badge badge-open">진행 중</span>' : '<span class="badge badge-closed">완결</span>') +
              "<span>챕터 " + (r.chapterCount || 0) + '</span><span>방장 ' + esc(r.ownerName || "-") + '</span><span>' + esc(timeAgo(r.updatedAt)) + " 수정</span></div>" +
            detailHtml +
          "</div>" +
          '<div class="ar-actions">' +
            '<button class="btn btn-soft btn-sm" type="button" onclick="RP.adminToggleRoomDetail(\'' + esc(param(r.id)) + '\')">' + (expanded ? "접기" : "챕터·후보") + "</button>" +
            '<button class="btn btn-ghost btn-sm" type="button" onclick="RP.adminToggleRoomStatus(\'' + esc(param(r.id)) + "','" + (r.status === "open" ? "closed" : "open") + '\')">' + (r.status === "open" ? "완결" : "다시 열기") + "</button>" +
            '<button class="btn btn-danger btn-sm" type="button" onclick="RP.adminDeleteRoom(\'' + esc(param(r.id)) + '\')">방 삭제</button>' +
          "</div>" +
        "</div>"
      );
    }).join("");
    tabHtml =
      '<div class="admin-col"><h3>방 · 챕터 관리 <span class="cnt">' + rooms.length + "</span></h3>" +
        (rooms.length ? rows : '<div class="empty-state"><h4>등록된 방이 없습니다</h4></div>') +
      "</div>";
  }

  appEl.innerHTML =
    '<div class="view admin-view">' +
      '<button class="back-link" type="button" onclick="RP.go(\'#/\')">← 이야기 서재로</button>' +
      '<div class="admin-head"><div><div class="modal-kicker">Master Console</div><h1>🛠 관리자 패널</h1></div>' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div style="color:var(--muted);font-size:12.5px">' + esc(state.user.email || "") + " · 마스터 계정</div>" +
        (location.hash.indexOf("cleanup") !== -1 ? '<button class="btn btn-danger btn-sm" type="button" onclick="RP.runCleanup()">🧹 QA 테스트 데이터 정리</button>' : "") + "</div></div>" +
      '<div class="admin-tabs">' +
        '<button class="admin-tab' + (tab === "requests" ? " active" : "") + '" type="button" onclick="RP.setAdminTab(\'requests\')">후원 요청' + (pending.length ? " (" + pending.length + ")" : "") + "</button>" +
        '<button class="admin-tab' + (tab === "settings" ? " active" : "") + '" type="button" onclick="RP.setAdminTab(\'settings\')">계좌 설정</button>' +
        '<button class="admin-tab' + (tab === "rooms" ? " active" : "") + '" type="button" onclick="RP.setAdminTab(\'rooms\')">방 관리</button>' +
      "</div>" +
      tabHtml +
    "</div>";

  const stForm = appEl.querySelector("#admin-settings-form");
  if (stForm) stForm.addEventListener("submit", saveDonationSettings);
}
async function saveDonationSettings(ev) {
  ev.preventDefault();
  const errEl = $("st-error"), okEl = $("st-success");
  errEl.classList.remove("show"); okEl.classList.remove("show");
  const bankName = $("st-bank").value.trim();
  const accountHolder = $("st-holder").value.trim();
  const accountNumber = $("st-acct").value.trim();
  const notice = $("st-notice").value.trim();
  if (!bankName || !accountNumber) { errEl.textContent = "은행명과 계좌번호를 입력해 주세요."; errEl.classList.add("show"); return; }
  try {
    await setDoc(doc(db, "settings", "donation"), {
      bankName: bankName, accountNumber: accountNumber, accountHolder: accountHolder, notice: notice,
      updatedAt: serverTimestamp(), updatedBy: state.user.email || ""
    }, { merge: true });
    okEl.textContent = "계좌 정보가 저장되었습니다. 후원 모달에 바로 반영됩니다.";
    okEl.classList.add("show");
    toast("후원 계좌 설정이 저장되었습니다.", "good");
  } catch (e) {
    console.error(e);
    errEl.textContent = friendlyError(e); errEl.classList.add("show");
  }
}
async function approveRequest(reqId) {
  const adminEmail = (state.user && state.user.email) || "";
  try {
    const result = await runTransaction(db, async function (tx) {
      const reqRef = doc(db, "pen_requests", reqId);
      const qSnap = await tx.get(reqRef);
      if (!qSnap.exists()) throw new Error("요청을 찾을 수 없습니다.");
      const q = qSnap.data();
      if (q.status !== "pending") throw new Error("이미 처리된 요청입니다.");
      const userRef = doc(db, "users", q.uid);
      const uSnap = await tx.get(userRef);
      if (!uSnap.exists()) throw new Error("사용자 정보를 찾을 수 없어요. (" + (q.userEmail || q.uid) + ")");
      const curPens = uSnap.data().pens || 0;
      const addPens = q.pens || 0;
      tx.update(reqRef, { status: "approved", processedAt: serverTimestamp(), processedBy: adminEmail });
      tx.update(userRef, { pens: curPens + addPens, updatedAt: serverTimestamp() });
      return { pens: addPens, name: q.depositorName || q.userName || "후원자", before: curPens };
    });
    toast("✅ " + result.name + "님께 펜 " + result.pens + "개를 지급했습니다. (보유 " + result.before + " → " + (result.before + result.pens) + "펜)", "good");
  } catch (e) {
    console.error(e);
    toast(friendlyError(e), "error");
  }
}
async function rejectRequest(reqId) {
  const ok = await confirmDialog("후원 요청 거절", "이 후원 요청을 거절 처리할까요? 펜은 지급되지 않으며, 요청자에게 거절 상태로 표시됩니다.", "거절 처리하기", true);
  if (!ok) return;
  try {
    await updateDoc(doc(db, "pen_requests", reqId), { status: "rejected", processedAt: serverTimestamp(), processedBy: (state.user && state.user.email) || "" });
    toast("요청을 거절 처리했습니다.", "");
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}
async function adminToggleRoomDetail(roomId) {
  if (state.adminExpandedRoom === roomId) { state.adminExpandedRoom = null; state.adminRoomDetail = null; renderAdmin(); return; }
  state.adminExpandedRoom = roomId;
  state.adminRoomDetail = null;
  renderAdmin();
  try {
    const [chSnap, candSnap] = await Promise.all([
      getDocs(query(collection(db, "rooms", roomId, "chapters"), orderBy("index", "asc"))),
      getDocs(query(collection(db, "rooms", roomId, "candidates"), orderBy("createdAt", "desc")))
    ]);
    state.adminRoomDetail = {
      roomId: roomId,
      chapters: chSnap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }),
      candidates: candSnap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })
    };
    renderAdmin();
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}
async function adminToggleRoomStatus(roomId, next) {
  const r = (state.rooms || []).find(function (x) { return x.id === roomId; });
  if (next === "closed") {
    const ok = await confirmDialog("방 완결 처리", "이 방을 완결 상태로 마감할까요? 새로운 챕터·후보·투표가 중단됩니다.", "완결 처리");
    if (!ok) return;
  }
  const patch = { status: next, updatedAt: serverTimestamp() };
  if (next === "open" && r && r.mode === "vote") {
    const d = tsToDate(r.roundDeadline);
    if (!d || d.getTime() <= Date.now()) patch.roundDeadline = Timestamp.fromDate(new Date(Date.now() + (r.roundDurationDays || 3) * 86400000));
  }
  if (next === "open" && r && r.mode === "turn" && (r.chapterCount || 0) >= (r.targetChapters || 8)) patch.targetChapters = (r.chapterCount || 0) + 2;
  try { await updateDoc(doc(db, "rooms", roomId), patch); toast(next === "closed" ? "방을 완결 처리했습니다." : "방을 다시 열었습니다.", "good"); }
  catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}
async function adminDeleteRoom(roomId) {
  const r = (state.rooms || []).find(function (x) { return x.id === roomId; });
  const ok = await confirmDialog("방 삭제", "「" + (r ? r.title : roomId) + "」 방과 모든 챕터·후보·투표를 영구히 삭제합니다. 되돌릴 수 없습니다.", "영구 삭제", true);
  if (!ok) return;
  try {
    const subNames = ["chapters", "candidates", "votes"];
    for (let i = 0; i < subNames.length; i++) {
      const snap = await getDocs(collection(db, "rooms", roomId, subNames[i]));
      for (let j = 0; j < snap.docs.length; j++) {
        const d = snap.docs[j];
        if (subNames[i] === "candidates") {
          const vSnap = await getDocs(collection(db, "rooms", roomId, "candidates", d.id, "votes")).catch(function () { return { docs: [] }; });
          for (let k = 0; k < vSnap.docs.length; k++) await deleteDoc(vSnap.docs[k].ref);
        }
        await deleteDoc(d.ref);
      }
    }
    await deleteDoc(doc(db, "rooms", roomId));
    if (state.adminExpandedRoom === roomId) { state.adminExpandedRoom = null; state.adminRoomDetail = null; }
    toast("방이 삭제되었습니다.", "good");
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}
async function adminDeleteChapter(roomId, chapterId) {
  const ok = await confirmDialog("챕터 삭제", "이 챕터를 삭제할까요? 되돌릴 수 없습니다.", "삭제", true);
  if (!ok) return;
  try {
    await deleteDoc(doc(db, "rooms", roomId, "chapters", chapterId));
    toast("챕터를 삭제했습니다.", "good");
    if (state.adminExpandedRoom === roomId) { const id = roomId; state.adminExpandedRoom = null; await adminToggleRoomDetail(id); }
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}
async function adminDeleteCandidate(roomId, candId) {
  const ok = await confirmDialog("후보 삭제", "이 후보를 삭제할까요? 되돌릴 수 없습니다.", "삭제", true);
  if (!ok) return;
  try {
    await deleteDoc(doc(db, "rooms", roomId, "candidates", candId));
    toast("후보를 삭제했습니다.", "good");
    if (state.adminExpandedRoom === roomId) { const id = roomId; state.adminExpandedRoom = null; await adminToggleRoomDetail(id); }
  } catch (e) { console.error(e); toast(friendlyError(e), "error"); }
}

/* ---------- temporary QA cleanup (removed after verification) ---------- */
async function runCleanup() {
  if (!isAdminUser()) { toast("관리자만 실행할 수 있습니다.", "error"); return; }
  const ok = await confirmDialog("QA 테스트 데이터 정리", "테스트 계정 데이터와 후원 요청, 테스트 챕터·후보·투표, QA 테스트 방을 삭제하고 시드 방 2개를 초기 상태로 되돌립니다.", "정리 실행", true);
  if (!ok) return;
  const log = [];
  try {
    const usersSnap = await getDocs(query(collection(db, "users"), where("email", "==", "relaypen.tester1@example.com")));
    for (let i = 0; i < usersSnap.docs.length; i++) {
      const u = usersSnap.docs[i];
      const uid = u.id;
      const cSnap = await getDocs(query(collection(db, "rooms", "seed-vote-704", "candidates"), where("authorId", "==", uid)));
      for (let j = 0; j < cSnap.docs.length; j++) await deleteDoc(cSnap.docs[j].ref);
      try { await deleteDoc(doc(db, "rooms", "seed-vote-704", "votes", uid)); } catch (e) {}
      const qSnap = await getDocs(query(collection(db, "pen_requests"), where("uid", "==", uid)));
      for (let j = 0; j < qSnap.docs.length; j++) await deleteDoc(qSnap.docs[j].ref);
      await deleteDoc(u.ref);
      log.push("테스트 계정 데이터 삭제");
    }
    const voteRoomRef = doc(db, "rooms", "seed-vote-704");
    const chSnap = await getDocs(collection(db, "rooms", "seed-vote-704", "chapters"));
    for (let j = 0; j < chSnap.docs.length; j++) await deleteDoc(chSnap.docs[j].ref);
    await updateDoc(voteRoomRef, {
      round: 1, chapterCount: 0,
      roundDeadline: Timestamp.fromDate(new Date("2026-12-21T14:59:00Z")),
      lastAdopted: deleteField(),
      participantCount: 3,
      writers: ["seed-author-a", "seed-author-b", "seed-author-c"],
      updatedAt: Timestamp.fromDate(new Date("2026-12-18T13:40:00Z"))
    });
    const turnRoomRef = doc(db, "rooms", "seed-turn-store");
    const chSnap2 = await getDocs(collection(db, "rooms", "seed-turn-store", "chapters"));
    for (let j = 0; j < chSnap2.docs.length; j++) { if ((chSnap2.docs[j].data().index || 0) >= 4) await deleteDoc(chSnap2.docs[j].ref); }
    await updateDoc(turnRoomRef, {
      chapterCount: 3, lastWriterId: "seed-writer-3", lastWriterName: "종이 달력",
      participantCount: 3, writers: ["seed-writer-1", "seed-writer-2", "seed-writer-3"], status: "open",
      updatedAt: Timestamp.fromDate(new Date("2026-12-18T13:10:00Z"))
    });
    await setDoc(doc(db, "settings", "donation"), {
      bankName: "", accountNumber: "", accountHolder: "",
      notice: "입금 후 '후원 신청하기'를 눌러 주세요. 입금자명이 확인되는 대로 펜이 지급됩니다.",
      updatedAt: serverTimestamp(), updatedBy: ""
    }, { merge: true });
    if (state.user) await updateDoc(doc(db, "users", state.user.uid), { pens: 2, updatedAt: serverTimestamp() });
    const roomsSnap = await getDocs(collection(db, "rooms"));
    for (let i = 0; i < roomsSnap.docs.length; i++) {
      const r = roomsSnap.docs[i];
      if (r.id !== "seed-vote-704" && r.id !== "seed-turn-store") {
        const subNames = ["chapters", "candidates", "votes"];
        for (let k = 0; k < subNames.length; k++) {
          const s = await getDocs(collection(db, "rooms", r.id, subNames[k]));
          for (let j = 0; j < s.docs.length; j++) await deleteDoc(s.docs[j].ref);
        }
        await deleteDoc(r.ref);
        log.push("QA 방 삭제");
      }
    }
    log.push("시드 방 초기화 · 계좌 설정 초기화");
    toast("QA 테스트 데이터 정리 완료: " + log.join(", "), "good");
    renderAdmin();
  } catch (e) { console.error(e); toast("정리 오류: " + friendlyError(e), "error"); }
}

/* ============================================================
   MISC UI actions
   ============================================================ */
function setFilter(f) { state.homeFilter = f; renderHome(); }
function scrollToRooms() { const el = $("rooms"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
function scrollToEl(id) { const el = $(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
function pickMode(btn) {
  btn.parentNode.querySelectorAll(".mode-option").forEach(function (b) { b.classList.remove("selected"); });
  btn.classList.add("selected");
  const mode = btn.getAttribute("data-mode");
  const wrap = $("cr-param-wrap");
  if (!wrap) return;
  const label = wrap.querySelector("label");
  const sel = wrap.querySelector("select");
  if (mode === "vote") {
    label.textContent = "라운드 마감 기간";
    sel.innerHTML = ROUND_DAYS.map(function (d) { return '<option value="' + d + '"' + (d === 3 ? " selected" : "") + ">" + d + "일 후 마감</option>"; }).join("");
  } else {
    label.textContent = "목표 챕터 수";
    sel.innerHTML = TARGET_CHAPTERS.map(function (d) { return '<option value="' + d + '"' + (d === 8 ? " selected" : "") + ">" + d + "장에서 완결</option>"; }).join("");
  }
}

/* ---------- Auth state ---------- */
function ensureUserDoc(user) {
  const ref = doc(db, "users", user.uid);
  return getDoc(ref).then(function (snap) {
    if (snap.exists()) return snap.data();
    const rawName = state.pendingNickname || user.displayName || (user.email ? user.email.split("@")[0] : "이름 없는 작가");
    const name = String(rawName).trim().slice(0, 16) || "이름 없는 작가";
    const data = {
      displayName: name,
      email: user.email || "",
      photoURL: user.photoURL || "",
      pens: 2,
      role: "user",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    return setDoc(ref, data).then(function () { return data; });
  });
}
async function onAuthChange(user) {
  state.user = user || null;
  if (state.unsubUserDoc) { try { state.unsubUserDoc(); } catch (e) {} state.unsubUserDoc = null; }
  if (state.unsubMyReq) { try { state.unsubMyReq(); } catch (e) {} state.unsubMyReq = null; }
  state.userDoc = null;
  state.myRequests = [];
  if (!user) {
    state.pendingNickname = null;
    renderHeader(); updateTabbar();
    if (penModalEl) renderPenModalBody();
    if (state.route.name === "room") { subscribeMyVote(state.route.roomId); renderRoom(); } else onRoute();
    return;
  }
  try {
    await ensureUserDoc(user);
  } catch (e) {
    console.error("ensureUserDoc", e);
    toast("사용자 정보를 준비하지 못했어요: " + friendlyError(e), "error");
  }
  state.pendingNickname = null;
  const uref = doc(db, "users", user.uid);
  state.unsubUserDoc = onSnapshot(uref, function (snap) {
    if (snap.exists()) state.userDoc = Object.assign({ id: snap.id }, snap.data());
    renderHeader(); updateTabbar();
    if (penModalEl) renderPenModalBody();
    if (state.route.name === "room") renderRoom();
    else if (state.route.name === "admin") renderAdmin();
    else renderHome();
  }, function (err) { console.warn("userDoc snapshot", err); });
  state.unsubMyReq = onSnapshot(query(collection(db, "pen_requests"), where("uid", "==", user.uid)), function (snap) {
    state.myRequests = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })
      .sort(function (a, b) { return tsMs(b.createdAt) - tsMs(a.createdAt); });
    if (penModalEl) renderPenModalBody();
  }, function (err) { console.warn("myRequests snapshot", err); });
  if (state.route.name === "room") { subscribeMyVote(state.route.roomId); renderRoom(); }
  else onRoute();
}

/* ============================================================
   BOOT
   ============================================================ */
window.RP = {
  go: navigate,
  openAuth: openAuth,
  switchAuthTab: switchAuthTab,
  closeTop: closeTopModal,
  openPen: openPen,
  pickTier: pickTier,
  openProfile: openProfile,
  openCreateRoom: openCreateRoom,
  pickMode: pickMode,
  openEditor: openEditor,
  toggleCand: toggleCand,
  vote: function (candId) { castVote(candId).then(function () { toast("투표 완료! 🗳️", "good"); }).catch(function (e) { console.error(e); toast(friendlyError(e), "error"); }); },
  finalizeRound: finalizeRound,
  closeRoom: closeRoom,
  reopenRoom: reopenRoom,
  setFilter: setFilter,
  scrollToRooms: scrollToRooms,
  scrollToEl: scrollToEl,
  logout: logout,
  goAdminFromModal: goAdminFromModal,
  setAdminTab: setAdminTab,
  approveRequest: approveRequest,
  rejectRequest: rejectRequest,
  adminToggleRoomDetail: adminToggleRoomDetail,
  adminToggleRoomStatus: adminToggleRoomStatus,
  adminDeleteRoom: adminDeleteRoom,
  adminDeleteChapter: adminDeleteChapter,
  adminDeleteCandidate: adminDeleteCandidate,
  runCleanup: runCleanup
};

/* header/tabbar static handlers */
document.addEventListener("click", function (e) {
  const navNew = e.target.closest && e.target.closest("#nav-new-room");
  if (navNew) { openCreateRoom(); return; }
  const navPen = e.target.closest && e.target.closest("#nav-pen");
  if (navPen) { openPen(); return; }
  const navHome = e.target.closest && e.target.closest("#header-nav [data-nav='home']");
  if (navHome) { e.preventDefault(); navigate("#/"); return; }
  const tb = e.target.closest && e.target.closest(".tb-item");
  if (tb) {
    const key = tb.getAttribute("data-tab");
    if (key === "home") navigate("#/");
    else if (key === "new-room") openCreateRoom();
    else if (key === "pen") openPen();
    else if (key === "me") { if (state.user) openProfile(); else openAuth("login"); }
  }
});

window.addEventListener("hashchange", onRoute);

async function boot() {
  renderHeader();
  startGlobalSubs();
  onAuthStateChanged(auth, function (user) { onAuthChange(user); });
  // handle redirect fallback result (Google sign-in on mobile)
  getRedirectResult(auth).then(function (res) {
    if (res && res.user) toast(currentName() + " 작가님, 환영합니다.", "good");
  }).catch(function (e) { console.warn("redirect result", e); });
  onRoute();
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function (e) { console.warn("sw", e); });
    });
  }
}
boot();

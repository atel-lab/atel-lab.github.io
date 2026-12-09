// ATEL content editor: forms + live preview, saved to GitHub as one commit (data file + uploaded files).
// Data shapes match data/*.json (see build.js). The preview reuses the site's own CSS and markup.
"use strict";
const REPO = "atel-lab/atel-lab.github.io", BRANCH = "main", TOKEN_KEY = "atel-admin-token";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const TAGS = { news: ["소식", "News"], paper: ["논문", "Paper"], award: ["수상", "Award"], grant: ["연구비", "Grant"], member: ["구성원", "Member"], talk: ["강연", "Talk"], conference: ["학회", "Conference"], position: ["직위", "Position"] };
const GROUPS = { graduate: "대학원생", undergraduate: "학부연구생", alumni: "졸업생" };
const SECTIONS = [["강의노트", "Lecture notes"], ["풀이", "Solutions"], ["부록", "Appendix"]];

// ---------- GitHub ----------
let token = localStorage.getItem(TOKEN_KEY) || "";
async function gh(path, body, method) {
  const r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    method: method || (body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!r.ok) {
    const e = new Error(r.status === 401 ? "토큰이 틀렸거나 만료됐어요." : r.status === 403 || r.status === 404 ? "이 토큰에는 저장 권한이 없어요 (Contents: Read and write 확인)." : `GitHub 오류 ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}
const headSha = async () => (await gh(`/git/ref/heads/${BRANCH}`)).object.sha;
async function readJson(name, ref) {
  const f = await gh(`/contents/data/${name}.json?ref=${ref}`);
  const bytes = Uint8Array.from(atob(f.content.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
const toBase64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
// Apply `change` to the newest copy of the file, so edits made elsewhere are not overwritten.
async function commit(name, change, uploads, message) {
  for (let attempt = 0; ; attempt++) {
    const parent = await headSha();
    const data = await readJson(name, parent);
    change(data);
    const tree = [{ path: `data/${name}.json`, mode: "100644", type: "blob", content: JSON.stringify(data, null, 2) + "\n" }];
    for (const u of uploads) {
      const blob = await gh("/git/blobs", { content: await toBase64(u.blob), encoding: "base64" });
      tree.push({ path: "public" + u.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const base = (await gh(`/git/commits/${parent}`)).tree.sha;
    const newTree = await gh("/git/trees", { base_tree: base, tree });
    const c = await gh("/git/commits", { message, tree: newTree.sha, parents: [parent] });
    try {
      await gh(`/git/refs/heads/${BRANCH}`, { sha: c.sha }, "PATCH");
      return data;
    } catch (e) {
      if (e.status !== 422 || attempt > 1) throw e; // 422 = someone else committed in between
    }
  }
}

// ---------- files ----------
const previews = new Map(); // path of a not-yet-deployed upload -> local object URL
const src = (p) => (!p ? "" : previews.get(p) || ".." + p);
const stamp = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6);
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((res) => c.toBlob(res, "image/webp", 0.85));
  const ext = blob.type === "image/webp" ? "webp" : "png";
  const path = `/assets/uploads/${stamp()}.${ext}`;
  previews.set(path, URL.createObjectURL(blob));
  return { path, blob };
}

// ---------- state ----------
const db = {};
let tab = "news";
let edit = null; // { original } while changing an existing entry
let draft = {};
let uploads = []; // { path, blob }
const nav = { group: "undergraduate", term: 0, course: 0, section: 0 };

const T = (o) => (o && (o.ko || o.en)) || "";
const pair = (o) => ({ ko: o?.ko || "", en: o?.en || "" });
const bi = (o) => { const ko = o?.ko || "", en = o?.en || ""; return !ko || !en ? esc(ko || en) : `<span data-l="ko">${esc(ko)}</span><span data-l="en">${esc(en)}</span>`; };

const courseOf = (data) => data[nav.term]?.courses[nav.course];
const sectionOf = (data, create) => {
  const c = courseOf(data);
  const [ko, en] = SECTIONS[nav.section];
  let s = c?.sections.find((x) => x.title.ko === ko);
  if (!s && create && c) c.sections.push((s = { title: { ko, en }, items: [] }));
  return s;
};
// the array the current tab edits, inside a data object
const listOf = (data, create) => (tab === "people" ? data[nav.group] : tab === "lectures" ? sectionOf(data, create)?.items || [] : data);

function blank() {
  if (tab === "news") return { date: today(), tag: "news", title: pair(), lines: [], images: [], links: [] };
  if (tab === "gallery") return { date: today(), title: pair(), photo: "" };
  if (tab === "people") return nav.group === "alumni" ? { name: "", note: pair(), affiliation: pair(), position: pair(), email: "", photo: "" } : { name: "", topic: pair(), email: "", photo: "" };
  return { title: pair(), links: [{ url: "", label: pair() }] };
}

// ---------- form ----------
const input = (key, label, value, extra = "") => `<div><label>${label}</label><input data-k="${key}" value="${esc(value)}" ${extra}></div>`;
// older entries only record the month
const dateInput = (v) => input("date", "날짜", v, `type="${/^\d{4}-\d{2}$/.test(v) ? "month" : "date"}"`);
const area = (key, label, value) => `<div><label>${label}</label><textarea data-k="${key}">${esc(value)}</textarea></div>`;
const options = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(l)}</option>`).join("");
const photos = (list) => list.map((p, i) => `<figure><img src="${esc(src(p))}" alt=""><button type="button" data-remove="${i}" aria-label="사진 빼기">×</button></figure>`).join("");
const drop = (text, accept, multiple) => `<label class="drop">${text}<input type="file" accept="${accept}"${multiple ? " multiple" : ""}></label>`;
const english = (inner) => `<details class="more"${edit ? " open" : ""}><summary>영어 입력 (선택 — 비우면 영어 화면에도 한글이 나옵니다)</summary>${inner}</details>`;

function renderForm() {
  const d = draft;
  const heading = `<h3>${edit ? "수정하기" : { news: "새 소식", gallery: "새 사진", people: "구성원 추가", lectures: "강의 자료 추가" }[tab]}</h3>`;
  let h = "";
  if (tab === "news") {
    h = drop("📷 사진을 여기에 끌어다 놓거나 눌러서 고르기", "image/*", true) + `<div class="thumbs-edit">${photos(d.images || [])}</div>`
      + `<div class="row">${dateInput(d.date)}<div><label>분류</label><select data-k="tag">${options(Object.entries(TAGS).map(([k, v]) => [k, v[0]]), d.tag)}</select></div></div>`
      + input("title.ko", "제목", d.title?.ko)
      + area("lines.ko", "내용 <small>엔터를 치면 한 줄씩 나뉩니다</small>", (d.lines || []).map((l) => l.ko || "").join("\n"))
      + input("link", "관련 링크 <small>선택</small>", d.links?.[0]?.url, 'type="url" placeholder="https://"')
      + english(input("title.en", "Title", d.title?.en) + area("lines.en", "Content <small>한글과 같은 줄 순서</small>", (d.lines || []).map((l) => l.en || "").join("\n")));
  } else if (tab === "gallery") {
    h = drop(edit ? "📷 바꿀 사진 고르기" : "📷 사진 끌어다 놓기 (여러 장이면 같은 날짜·설명으로 한 번에)", "image/*", !edit) + `<div class="thumbs-edit">${photos(d.all || (d.photo ? [d.photo] : []))}</div>`
      + `<div class="row">${dateInput(d.date)}</div>` + input("title.ko", "설명", d.title?.ko) + english(input("title.en", "Caption", d.title?.en));
  } else if (tab === "people") {
    const alumni = nav.group === "alumni";
    h = `<label>구분</label><select data-nav="group">${options(Object.entries(GROUPS), nav.group)}</select>`
      + drop("📷 얼굴 사진 고르기", "image/*", false) + `<div class="thumbs-edit">${photos(d.photo ? [d.photo] : [])}</div>`
      + input("name", "이름 (영문)", d.name)
      + (alumni ? input("note.ko", "과정", d.note?.ko) + input("affiliation.ko", "현 소속", d.affiliation?.ko) + input("position.ko", "직책", d.position?.ko) : input("topic.ko", "연구 주제", d.topic?.ko))
      + input("email", "이메일", d.email, 'type="email"')
      + english(alumni ? input("note.en", "Program", d.note?.en) + input("affiliation.en", "Affiliation", d.affiliation?.en) + input("position.en", "Position", d.position?.en) : input("topic.en", "Research topic", d.topic?.en));
  } else {
    const term = db.lectures[nav.term];
    h = `<div class="row"><div><label>학기</label><select data-nav="term">${options(db.lectures.map((t, i) => [i, `${t.year} ${T(t.term)}`]), nav.term)}</select></div>`
      + `<div><label>강의</label><select data-nav="course">${options(term.courses.map((c, i) => [i, T(c.name)]), nav.course)}</select></div>`
      + `<div><label>묶음</label><select data-nav="section">${options(SECTIONS.map((s, i) => [i, s[0]]), nav.section)}</select></div></div>`
      + input("title.ko", "자료 이름", d.title?.ko, 'placeholder="Lecture 9"')
      + drop("📎 PDF 파일 올리기 (20 MB까지)", "application/pdf", false)
      + input("link", "또는 파일 주소 (Dropbox 등)", d.links?.[0]?.url)
      + english(input("title.en", "File name", d.title?.en))
      + `<p class="hint">새 학기·새 강의 추가는 위의 "고급 편집"에서 합니다.</p>`;
  }
  $("#form").innerHTML = heading + h + `<div class="actions">${edit ? '<button type="button" id="cancel">취소</button>' : ""}<button class="primary">홈페이지에 올리기</button></div>`;
}

function readForm() {
  const val = (k) => $(`#form [data-k="${k}"]`)?.value.trim();
  for (const el of $$("#form [data-k]")) {
    const [key, lang] = el.dataset.k.split(".");
    if (lang && key !== "lines") (draft[key] ||= pair())[lang] = el.value.trim();
    else if (!lang && key !== "link") draft[key] = el.value.trim();
  }
  if (tab === "news") {
    // untrimmed, so blank lines keep the two language boxes aligned row by row
    const raw = (k) => ($(`#form [data-k="${k}"]`)?.value || "").split("\n");
    const ko = raw("lines.ko"), en = raw("lines.en");
    draft.lines = Array.from({ length: Math.max(ko.length, en.length) }, (_, i) => ({ ko: (ko[i] || "").trim(), en: (en[i] || "").trim() })).filter((l) => l.ko || l.en);
    // the form shows the first link only; any further links are kept
    const url = val("link"), rest = (draft.links || []).slice(1);
    draft.links = url ? [{ label: draft.links?.[0]?.label || { ko: "링크", en: "Link" }, url }, ...rest] : rest;
  }
  if (tab === "lectures") {
    const rest = (draft.links || []).slice(1);
    draft.links = [{ ...(draft.links?.[0] || { label: pair() }), url: val("link") || "" }, ...rest];
  }
}

async function addFiles(files) {
  for (const file of files) {
    if (tab === "lectures") {
      if (file.type !== "application/pdf") return toast("PDF 파일만 올릴 수 있어요.", true);
      if (file.size > 20 * 1024 * 1024) return toast("20 MB보다 큰 파일은 Dropbox 링크를 써 주세요.", true);
      const name = file.name.replace(/\.pdf$/i, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
      const path = `/assets/uploads/files/${stamp()}${name ? "-" + name : ""}.pdf`;
      uploads = [{ path, blob: file }];
      draft.links[0] = { ...(draft.links[0] || { label: pair() }), url: path };
      if (!draft.title.ko) draft.title.ko = file.name.replace(/\.pdf$/i, "");
      continue;
    }
    if (!file.type.startsWith("image/")) { toast("사진 파일만 올릴 수 있어요.", true); continue; }
    let up;
    try { up = await shrinkImage(file); } catch { toast(`${file.name}: 이 형식은 읽을 수 없어요. JPG나 PNG로 저장해 주세요.`, true); continue; }
    uploads.push(up);
    if (tab === "news") (draft.images ||= []).push(up.path);
    else if (tab === "gallery" && !edit) (draft.all ||= []).push(up.path);
    else draft.photo = up.path;
  }
  renderForm(); renderPreview();
}

// ---------- preview ----------
function previewHtml() {
  const d = draft;
  if (tab === "news") {
    const [ko, en] = TAGS[d.tag] || TAGS.news;
    return `<div class="acc is-open"><div class="acc-inner"><article class="item news-item tag-${esc(d.tag)}"><span class="item-no">${esc((d.date || "").replace(/-/g, "."))}</span><div class="item-main"><p class="tag">${bi({ ko, en })}</p><h3>${bi(d.title) || "제목"}</h3><ul>${(d.lines || []).map((l) => `<li>${bi(l)}</li>`).join("")}</ul>${(d.images || []).length ? `<div class="thumbs">${d.images.map((p) => `<a><img src="${esc(src(p))}" alt=""></a>`).join("")}</div>` : ""}${(d.links || []).length ? `<p class="links">${d.links.map((l) => `<a class="chip-link">${bi(l.label)} ↗</a>`).join("")}</p>` : ""}</div></article></div></div>`;
  }
  if (tab === "gallery") {
    const list = d.all?.length ? d.all : [d.photo];
    return `<div class="photo-grid">${list.map((p) => `<figure class="shot${p ? "" : " shot-empty"}">${p ? `<a><img src="${esc(src(p))}" alt=""></a>` : '<div class="ph"></div>'}<figcaption><b>${esc((d.date || "").replace(/-/g, "."))}</b>${bi(d.title) || "설명"}</figcaption></figure>`).join("")}</div>`;
  }
  if (tab === "people") {
    const face = d.photo ? `<img class="avatar photo" src="${esc(src(d.photo))}" alt="">` : `<div class="avatar">${esc((d.name || "?")[0])}</div>`;
    const role = nav.group === "alumni" ? bi(d.note) : bi(nav.group === "graduate" ? { ko: "대학원생", en: "Graduate Student" } : { ko: "학부연구생", en: "Undergraduate Student" });
    const topic = nav.group === "alumni" ? `${bi(d.affiliation)}<br>${bi(d.position)}` : bi(d.topic);
    return `<div class="people-grid"><div class="person k-a">${face}<h3>${esc(d.name || "Name")}</h3><p class="role">${role}</p><p class="topic">${topic}</p>${d.email ? `<a class="mail">${esc(d.email)}</a>` : ""}</div></div>`;
  }
  const items = clone(sectionOf(db.lectures)?.items || []);
  const at = edit ? items.findIndex((x) => same(x, edit.original)) : -1;
  if (at >= 0) items[at] = d; else items.push(d);
  const row = (i) => `<li><a class="file-link">${bi(i.title) || "자료 이름"} <i>PDF ↗</i></a></li>`;
  return `<details class="course" open><summary><h3>${bi(courseOf(db.lectures)?.name)}</h3></summary><div class="course-body"><section><h4>${bi({ ko: SECTIONS[nav.section][0], en: SECTIONS[nav.section][1] })}</h4><ul>${items.map(row).join("")}</ul></section></div></details>`;
}

const view = { width: "pc", lang: "ko" };
function renderPreview() {
  const frame = $("#pv"), doc = frame.contentDocument;
  if (!doc?.body?.dataset.ready) return;
  doc.documentElement.classList.toggle("lang-en", view.lang === "en");
  doc.body.innerHTML = `<div style="padding:20px">${previewHtml()}</div>`;
  fit();
}
// Lay the frame out at a real PC or phone width, then scale it into the panel.
function fit() {
  const frame = $("#pv"), box = $("#pv-box"), width = view.width === "pc" ? 960 : 375;
  frame.style.width = width + "px";
  const k = Math.min(1, box.clientWidth / width);
  const height = Math.max(240, frame.contentDocument.body.firstElementChild?.offsetHeight || 240);
  frame.style.height = height + "px";
  frame.style.transform = `scale(${k})`;
  frame.style.marginLeft = Math.max(0, (box.clientWidth - width * k) / 2) + "px";
  box.style.height = height * k + "px";
}
function setupPreview() {
  const frame = $("#pv");
  frame.onload = () => { frame.contentDocument.body.dataset.ready = "1"; renderPreview(); };
  frame.srcdoc = `<!doctype html><html lang="ko"><head><link rel="stylesheet" href="../css/style.css"><style>*{animation:none!important;transition:none!important}body{background:#f6f7fa;overflow:hidden}img{max-width:100%}</style></head><body></body></html>`;
  frame.contentWindow?.addEventListener("resize", fit);
  addEventListener("resize", () => frame.contentDocument?.body?.dataset.ready && fit());
  // images change the height after they load
  frame.addEventListener("load", () => frame.contentDocument.addEventListener("load", fit, true));
}

// ---------- list of existing entries ----------
function renderList() {
  const items = listOf(db[tab]);
  const byDate = tab === "news" || tab === "gallery";
  const shown = items.map((x, i) => [x, i]);
  if (byDate) shown.sort((a, b) => b[0].date.localeCompare(a[0].date));
  $("#list-title").textContent = { news: "올린 소식", gallery: "올린 사진", people: GROUPS[nav.group], lectures: "이 묶음의 자료" }[tab] + ` (${items.length})`;
  $("#list").innerHTML = shown.map(([x, i]) => {
    const img = tab === "news" ? x.images?.[0] : x.photo;
    const title = tab === "people" ? x.name : T(x.title);
    const sub = tab === "people" ? T(x.topic || x.affiliation) : byDate ? x.date : x.links?.[0]?.url?.split("?")[0].split("/").pop();
    const move = byDate ? "" : `<button type="button" data-move="-1" data-i="${i}" aria-label="위로">↑</button><button type="button" data-move="1" data-i="${i}" aria-label="아래로">↓</button>`;
    return `<div class="entry">${tab === "lectures" ? "" : img ? `<img src="${esc(src(img))}" alt="" loading="lazy">` : '<div class="noimg"></div>'}<div class="t">${esc(title)}<small>${esc(sub)}</small></div>${move}<button type="button" data-edit="${i}">수정</button><button type="button" data-del="${i}">삭제</button></div>`;
  }).join("") || '<p class="hint">아직 없습니다.</p>';
}

// ---------- actions ----------
let toastTimer;
function toast(msg, error) {
  const el = $("#toast");
  el.textContent = msg; el.className = error ? "err" : ""; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), error ? 8000 : 6000);
}
function reset() {
  edit = null; draft = blank(); uploads = [];
  renderForm(); renderPreview(); renderList();
}
let saving = false;
async function save(change, files, message, done) {
  if (saving) return;
  saving = true;
  $$("#app button").forEach((b) => (b.disabled = true));
  toast("저장하는 중입니다…");
  try {
    db[tab] = await commit(tab, change, files, message);
    toast(done);
    reset();
  } catch (e) {
    toast(e.message + " 입력한 내용은 그대로 남아 있어요.", true);
  } finally {
    saving = false;
    $$("#app button").forEach((b) => (b.disabled = false));
  }
}
const GONE = "다른 곳에서 먼저 바뀌었어요. 새로고침한 뒤 다시 해 주세요.";
const indexIn = (list, original) => { const i = list.findIndex((x) => same(x, original)); if (i < 0) throw new Error(GONE); return i; };

// do not store empty "ko" / "en" keys
function clean(o) {
  if (!o || typeof o !== "object") return o;
  for (const [k, v] of Object.entries(o)) {
    if ((k === "ko" || k === "en") && v === "") delete o[k];
    else clean(v);
  }
  return o;
}

function submit() {
  readForm();
  const d = clean(clone(draft));
  const need = tab === "people" ? !d.name && "이름" : !d.title?.ko && !d.title?.en && (tab === "gallery" ? "설명" : tab === "news" ? "제목" : "자료 이름");
  if (need) return toast(`${need}을(를) 입력해 주세요.`, true);
  if ((tab === "news" || tab === "gallery") && !d.date) return toast("날짜를 골라 주세요.", true);
  if (tab === "gallery" && !d.photo && !d.all?.length) return toast("사진을 골라 주세요.", true);
  if (tab === "lectures" && !d.links[0].url) return toast("PDF를 올리거나 파일 주소를 넣어 주세요.", true);
  const entries = tab === "gallery" && !edit ? d.all.map((photo) => ({ date: d.date, title: d.title, photo })) : [d];
  delete d.all;
  const used = JSON.stringify(entries);
  const original = edit?.original;
  save(
    (data) => {
      const list = listOf(data, true);
      if (original) list[indexIn(list, original)] = d;
      else if (tab === "news" || tab === "gallery") list.unshift(...entries);
      else list.push(...entries);
    },
    uploads.filter((u) => used.includes(u.path)),
    `관리 화면: ${tab} ${original ? "수정" : "추가"}`,
    "올렸습니다. 1~2분 뒤 홈페이지에 반영됩니다."
  );
}

async function start() {
  $("#login").hidden = true;
  try {
    const sha = await headSha();
    for (const name of ["news", "gallery", "people", "lectures"]) db[name] = await readJson(name, sha);
  } catch (e) {
    localStorage.removeItem(TOKEN_KEY);
    $("#login").hidden = false;
    return toast(e.message, true);
  }
  localStorage.setItem(TOKEN_KEY, token);
  $("#app").hidden = false; $("#logout").hidden = false;
  setupPreview();
  switchTab("news");
}
function switchTab(name) {
  tab = name;
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  reset();
}

$("#login form").addEventListener("submit", (e) => { e.preventDefault(); token = $("#token").value.trim(); $("#token").value = ""; start(); });
$("#logout").addEventListener("click", () => { localStorage.removeItem(TOKEN_KEY); location.reload(); });
$("#tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) switchTab(b.dataset.tab); });
const form = $("#form");
form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
form.addEventListener("input", (e) => { if (e.target.dataset.k) { readForm(); renderPreview(); } });
form.addEventListener("change", (e) => {
  if (e.target.type === "file") return void (readForm(), addFiles([...e.target.files]));
  const key = e.target.dataset.nav;
  if (!key) return;
  nav[key] = key === "group" ? e.target.value : Number(e.target.value);
  if (key === "term") nav.course = 0;
  reset();
});
form.addEventListener("click", (e) => {
  if (e.target.id === "cancel") return reset();
  const r = e.target.dataset.remove;
  if (r === undefined) return;
  readForm();
  if (tab === "news") draft.images.splice(r, 1);
  else if (draft.all) draft.all.splice(r, 1);
  else draft.photo = "";
  renderForm(); renderPreview();
});
for (const type of ["dragover", "dragleave", "drop"]) {
  form.addEventListener(type, (e) => {
    e.preventDefault();
    $(".drop", form)?.classList.toggle("over", type === "dragover");
    if (type === "drop") { readForm(); addFiles([...e.dataTransfer.files]); }
  });
}
// a file dropped outside the box must not navigate away and lose the form
for (const type of ["dragover", "drop"]) addEventListener(type, (e) => e.preventDefault());
$("#list").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const items = listOf(db[tab]);
  if (b.dataset.edit !== undefined) {
    const original = clone(items[b.dataset.edit]);
    edit = { original }; draft = clone(original); uploads = [];
    renderForm(); renderPreview();
    form.scrollIntoView({ behavior: "smooth" });
  } else if (b.dataset.del !== undefined) {
    const original = clone(items[b.dataset.del]);
    if (!confirm(`"${original.name || T(original.title)}" 항목을 삭제할까요?`)) return;
    save((data) => { const list = listOf(data); list.splice(indexIn(list, original), 1); }, [], `관리 화면: ${tab} 삭제`, "삭제했습니다. 1~2분 뒤 반영됩니다.");
  } else if (b.dataset.move) {
    const original = clone(items[b.dataset.i]), step = Number(b.dataset.move);
    save((data) => {
      const list = listOf(data), i = indexIn(list, original), j = i + step;
      if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
    }, [], `관리 화면: ${tab} 순서 변경`, "순서를 바꿨습니다.");
  }
});
for (const [id, key] of [["#pv-width", "width"], ["#pv-lang", "lang"]]) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    view[key] = b.dataset.v;
    $$("button", $(id)).forEach((x) => x.classList.toggle("on", x === b));
    renderPreview();
  });
}

if (token) start(); else $("#login").hidden = false;

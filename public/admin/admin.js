// ATEL content editor: forms + live preview, saved to GitHub as one commit (data file + uploaded files).
// Data shapes match data/*.json (see build.js). The preview reuses the site's own CSS and markup.
"use strict";
const REPO = "atel-lab/atel-lab.github.io", BRANCH = "main", TOKEN_KEY = "atel-admin-token";
const FILES = ["news", "gallery", "people", "lectures", "publications", "patents", "awards", "projects", "facility", "research", "site"];
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dot = (d) => String(d || "").replace(/-/g, ".");
const T = (o) => (typeof o === "string" ? o : (o && (o.ko || o.en)) || "");
const pair = (o) => ({ ko: o?.ko || "", en: o?.en || "" });
const bi = (o) => { if (typeof o === "string") return esc(o); const ko = o?.ko || "", en = o?.en || ""; return !ko || !en ? esc(ko || en) : `<span data-l="ko">${esc(ko)}</span><span data-l="en">${esc(en)}</span>`; };
const L = (ko, en) => bi({ ko, en });

const TAGS = { news: ["소식", "News"], paper: ["논문", "Paper"], award: ["수상", "Award"], grant: ["연구비", "Grant"], member: ["구성원", "Member"], talk: ["강연", "Talk"], conference: ["학회", "Conference"], position: ["직위", "Position"] };
const GROUPS = { graduate: "대학원생", undergraduate: "학부연구생", alumni: "졸업생" };
const SECTIONS = [["강의노트", "Lecture notes"], ["풀이", "Solutions"], ["부록", "Appendix"]];
const COUNTRIES = { "South Korea": "대한민국", "United States": "미국", Japan: "일본" };
const PROJECT_GROUPS = { ongoing: "진행 중", completed: "완료" };
const RESEARCH = { topics: "주요 연구 주제", ongoing: "진행 중 연구", previous: "이전 연구 항목" };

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
// Files uploaded through the editor that this change stops using, and that no other data file uses.
// Only assets/uploads is ever removed: the photos the site was built with stay.
const uploadsIn = (data) => new Set(JSON.stringify(data).match(/assets\/uploads\/[^"\\?#]+/g) || []);
async function unused(name, before, data, ref) {
  const now = uploadsIn(data);
  let gone = [...before].filter((p) => !now.has(p));
  if (!gone.length) return [];
  for (const f of await gh(`/contents/data?ref=${ref}`)) {
    const other = f.name.replace(/\.json$/, "");
    if (other === name || other === f.name) continue;
    const used = uploadsIn(await readJson(other, ref));
    gone = gone.filter((p) => !used.has(p));
  }
  const found = [];
  for (const p of gone) {
    try { await gh(`/contents/public/${p}?ref=${ref}`); found.push(p); } // removing a missing file would fail the commit
    catch (e) { if (e.status !== 404) throw e; }
  }
  return found;
}
// Apply `change` to the newest copy of the file, so edits made elsewhere are not overwritten.
async function commit(name, change, uploads, message) {
  for (let attempt = 0; ; attempt++) {
    const parent = await headSha();
    const data = await readJson(name, parent);
    const before = uploadsIn(data);
    change(data);
    const tree = [{ path: `data/${name}.json`, mode: "100644", type: "blob", content: JSON.stringify(data, null, 2) + "\n" }];
    for (const u of uploads) {
      const blob = await gh("/git/blobs", { content: await toBase64(u.blob), encoding: "base64" });
      tree.push({ path: "public" + u.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    for (const p of await unused(name, before, data, parent)) tree.push({ path: "public/" + p, mode: "100644", type: "blob", sha: null });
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
const src = (p) => (!p ? "" : previews.get(p) || (p.startsWith("/") ? ".." + p : "../" + p));
const stamp = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6);
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((res) => c.toBlob(res, "image/webp", 0.85));
  const path = `/assets/uploads/${stamp()}.${blob.type === "image/webp" ? "webp" : "png"}`;
  previews.set(path, URL.createObjectURL(blob));
  return { path, blob };
}

// ---------- state ----------
const db = {};
let tab = "news";
let edit = null; // { original } while changing an existing entry
let draft = {};
let uploads = []; // { path, blob }
const nav = { group: "undergraduate", term: 0, course: 0, section: 0, project: "ongoing", fgroup: 0, research: "ongoing", rgroup: 0 };

// ---------- form pieces ----------
const input = (key, label, value, extra = "") => `<div><label>${label}</label><input data-k="${key}" value="${esc(value)}" ${extra}></div>`;
const area = (key, label, value, extra = "") => `<div><label>${label}</label><textarea data-k="${key}" ${extra}>${esc(value)}</textarea></div>`;
const options = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(l)}</option>`).join("");
const choose = (attr, label, list, sel) => `<div><label>${label}</label><select ${attr}>${options(list, sel)}</select></div>`;
const row = (...x) => `<div class="row">${x.join("")}</div>`;
const photos = (list) => `<div class="thumbs-edit">${list.filter(Boolean).map((p, i) => `<figure><img src="${esc(src(p))}" alt=""><button type="button" data-remove="${i}" aria-label="사진 빼기">×</button></figure>`).join("")}</div>`;
const drop = (text, accept, multiple) => `<label class="drop">${text}<input type="file" accept="${accept}"${multiple ? " multiple" : ""}></label>`;
const english = (inner) => `<details class="more"${edit ? " open" : ""}><summary>영어 입력 (선택 — 비우면 영어 화면에도 한글이 나옵니다)</summary>${inner}</details>`;
// older entries only record the month
const dateInput = (v) => input("date", "날짜", v, `type="${/^\d{4}-\d{2}$/.test(v) ? "month" : "date"}"`);
// untrimmed, so blank lines keep the two language boxes aligned row by row
const rawLines = (k) => ($(`#form [data-raw="${k}"]`)?.value || "").split("\n");
const linesArea = (name, label, value) => area("", label, value, `data-raw="${name}"`).replace('data-k="" ', "");
const zip = (a, b, f) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => f((a[i] || "").trim(), (b[i] || "").trim()));

// ---------- preview pieces ----------
const item = (no, main, cls = "", extra = "") => `<div class="acc is-open"><div class="acc-inner"><article class="item ${cls}"><span class="item-no">${no}</span><div class="item-main">${main}</div>${extra}</article></div></div>`;
const img = (p) => (p ? `<img src="${esc(src(p))}" alt="">` : "");
// the existing entries with the one being typed put in its place
function withDraft(list, atTop) {
  const items = clone(list || []);
  const at = edit ? items.findIndex((x) => same(x, edit.original)) : -1;
  if (at >= 0) items[at] = draft; else atTop ? items.unshift(draft) : items.push(draft);
  return items;
}

// ---------- one definition per menu entry ----------
const byYear = (list) => list.map((x, i) => [x, i]).sort((a, b) => (b[0].year || 0) - (a[0].year || 0));
const byDate = (list) => list.map((x, i) => [x, i]).sort((a, b) => String(b[0].date).localeCompare(String(a[0].date)));

function publications(type, name) {
  return {
    file: "publications", heading: `새 ${name}`, listTitle: `올린 ${name}`, atTop: true, order: byYear,
    list: (d) => d,
    filter: (x) => x.type === type,
    blank: () => ({ type, year: new Date().getFullYear(), ...(type === "journal" ? { no: Math.max(0, ...db.publications.map((x) => x.no || 0)) + 1 } : {}), title: "", authors: "", venue: "", url: "" }),
    form: (d) => (type === "journal" ? drop("🖼️ 대표 그림 (선택)", "image/*") + photos([d.figure]) : "")
      + row(input("year", "연도", d.year, 'type="number" data-num'), type === "journal" ? input("no", "번호", d.no, 'type="number" data-num') : "")
      + input("title", "제목", d.title) + input("authors", "저자 <small>† 제1저자, * 교신저자</small>", d.authors)
      + input("venue", type === "journal" ? "저널명" : "학회명", d.venue) + input("url", "링크 <small>선택</small>", d.url, 'type="url"')
      + (type === "journal" ? input("metric.en", "지표 <small>예: IF 3.4 · Q2 (선택)</small>", d.metric?.en) + english(input("metric.ko", "지표 (한글 화면에서 다르게 보일 때만)", d.metric?.ko)) : ""),
    file_: "figure",
    need: (d) => (!d.title ? "제목" : !d.year ? "연도" : ""),
    preview: (d) => item(d.no ? "#" + esc(d.no) : "·", `<h3>${esc(d.title || "제목")}</h3><p class="authors">${esc(d.authors).replace(/(Seungtae Oh)/g, "<b>$1</b>")}</p><p class="venue"><em>${esc(d.venue)}</em>, ${esc(d.year)}${T(d.metric) ? ` <span class="metric">${bi(d.metric)}</span>` : ""}</p><p class="links">${d.url ? `<a class="chip-link">${L("논문 보기", "Paper")} ↗</a>` : ""}</p>`, "pub", d.figure ? `<a class="pub-fig">${img(d.figure)}</a>` : ""),
    row: (x) => ({ img: x.figure, title: x.title, sub: `${x.year} · ${x.venue}` }),
  };
}

const TABS = {
  news: {
    file: "news", heading: "새 소식", listTitle: "올린 소식", atTop: true, order: byDate,
    list: (d) => d,
    blank: () => ({ date: today(), tag: "news", title: pair(), lines: [], images: [], links: [] }),
    form: (d) => drop("📷 사진을 여기에 끌어다 놓거나 눌러서 고르기", "image/*", true) + photos(d.images || [])
      + row(dateInput(d.date), choose('data-k="tag"', "분류", Object.entries(TAGS).map(([k, v]) => [k, v[0]]), d.tag))
      + input("title.ko", "제목", d.title?.ko)
      + linesArea("ko", "내용 <small>엔터를 치면 한 줄씩 나뉩니다</small>", (d.lines || []).map((l) => l.ko || "").join("\n"))
      + input("link", "관련 링크 <small>선택</small>", d.links?.[0]?.url, 'type="url" placeholder="https://" data-skip')
      + english(input("title.en", "Title", d.title?.en) + linesArea("en", "Content <small>한글과 같은 줄 순서</small>", (d.lines || []).map((l) => l.en || "").join("\n"))),
    read(d) {
      d.lines = zip(rawLines("ko"), rawLines("en"), (ko, en) => ({ ko, en })).filter((l) => l.ko || l.en);
      const url = $('#form [data-k="link"]').value.trim(), rest = (d.links || []).slice(1); // only the first link is in the form
      d.links = url ? [{ label: d.links?.[0]?.label || { ko: "링크", en: "Link" }, url }, ...rest] : rest;
    },
    addImage: (d, p) => (d.images ||= []).push(p),
    removeImage: (d, i) => d.images.splice(i, 1),
    need: (d) => (!T(d.title) ? "제목" : !d.date ? "날짜" : ""),
    preview(d) {
      const [ko, en] = TAGS[d.tag] || TAGS.news;
      return item(esc(dot(d.date)), `<p class="tag">${L(ko, en)}</p><h3>${bi(d.title) || "제목"}</h3><ul>${(d.lines || []).map((l) => `<li>${bi(l)}</li>`).join("")}</ul>${(d.images || []).length ? `<div class="thumbs">${d.images.map((p) => `<a>${img(p)}</a>`).join("")}</div>` : ""}${(d.links || []).length ? `<p class="links">${d.links.map((l) => `<a class="chip-link">${bi(l.label)} ↗</a>`).join("")}</p>` : ""}`, `news-item tag-${esc(d.tag)}`);
    },
    row: (x) => ({ img: x.images?.[0], title: T(x.title), sub: x.date }),
  },

  gallery: {
    file: "gallery", heading: "새 사진", listTitle: "올린 사진", atTop: true, order: byDate,
    list: (d) => d,
    blank: () => ({ date: today(), title: pair(), photo: "" }),
    form: (d) => drop(edit ? "📷 바꿀 사진 고르기" : "📷 사진 끌어다 놓기 (여러 장이면 같은 날짜·설명으로 한 번에)", "image/*", !edit) + photos(d.all || [d.photo])
      + row(dateInput(d.date)) + input("title.ko", "설명", d.title?.ko) + english(input("title.en", "Caption", d.title?.en)),
    addImage: (d, p) => (edit ? (d.photo = p) : (d.all ||= []).push(p)),
    removeImage: (d, i) => (d.all ? d.all.splice(i, 1) : (d.photo = "")),
    need: (d) => (!T(d.title) ? "설명" : !d.date ? "날짜" : !d.photo && !d.all?.length ? "사진" : ""),
    entries: (d) => (d.all ? d.all.map((photo) => ({ date: d.date, title: d.title, photo })) : [d]),
    preview: (d) => `<div class="photo-grid">${(d.all?.length ? d.all : [d.photo]).map((p) => `<figure class="shot${p ? "" : " shot-empty"}">${p ? `<a>${img(p)}</a>` : '<div class="ph"></div>'}<figcaption><b>${esc(dot(d.date))}</b>${bi(d.title) || "설명"}</figcaption></figure>`).join("")}</div>`,
    row: (x) => ({ img: x.photo, title: T(x.title), sub: x.date }),
  },

  people: {
    file: "people", heading: "구성원 추가", movable: true,
    listTitle: () => GROUPS[nav.group],
    list: (d) => d[nav.group],
    blank: () => (nav.group === "alumni" ? { name: "", note: pair(), affiliation: pair(), position: pair(), email: "", photo: "" } : { name: "", topic: pair(), email: "", photo: "" }),
    form(d) {
      const alumni = nav.group === "alumni";
      return choose('data-nav="group"', "구분", Object.entries(GROUPS), nav.group)
        + drop("📷 얼굴 사진 고르기", "image/*") + photos([d.photo]) + input("name", "이름 (영문)", d.name)
        + (alumni ? input("note.ko", "과정", d.note?.ko) + input("affiliation.ko", "현 소속", d.affiliation?.ko) + input("position.ko", "직책", d.position?.ko) : input("topic.ko", "연구 주제", d.topic?.ko))
        + input("email", "이메일", d.email, 'type="email"')
        + english(alumni ? input("note.en", "Program", d.note?.en) + input("affiliation.en", "Affiliation", d.affiliation?.en) + input("position.en", "Position", d.position?.en) : input("topic.en", "Research topic", d.topic?.en))
        + `<p class="hint">지도교수 정보는 "고급 편집 → 구성원"에서 고칩니다.</p>`;
    },
    need: (d) => (!d.name ? "이름" : ""),
    preview(d) {
      const face = d.photo ? `<img class="avatar photo" src="${esc(src(d.photo))}" alt="">` : `<div class="avatar">${esc((d.name || "?")[0])}</div>`;
      const role = nav.group === "alumni" ? bi(d.note) : nav.group === "graduate" ? L("대학원생", "Graduate Student") : L("학부연구생", "Undergraduate Student");
      const topic = nav.group === "alumni" ? `${bi(d.affiliation)}<br>${bi(d.position)}` : bi(d.topic);
      return `<div class="people-grid"><div class="person k-a">${face}<h3>${esc(d.name || "Name")}</h3><p class="role">${role}</p><p class="topic">${topic}</p>${d.email ? `<a class="mail">${esc(d.email)}</a>` : ""}</div></div>`;
    },
    row: (x) => ({ img: x.photo, title: x.name, sub: T(x.topic || x.affiliation) }),
  },

  publications: publications("journal", "논문"),
  conferences: publications("conference", "학회 발표"),

  patents: {
    file: "patents", heading: "새 특허", listTitle: "올린 특허", atTop: true, order: byYear,
    list: (d) => d,
    blank: () => ({ year: new Date().getFullYear(), country: "South Korea", title: pair(), number: "" }),
    form: (d) => row(input("year", "연도", d.year, 'type="number" data-num'), choose('data-k="country"', "국가", Object.entries(COUNTRIES), d.country))
      + input("title.ko", "발명 명칭", d.title?.ko) + input("number", "등록번호", d.number) + english(input("title.en", "Title", d.title?.en)),
    need: (d) => (!T(d.title) ? "발명 명칭" : !d.year ? "연도" : ""),
    preview: (d) => item(L(COUNTRIES[d.country] || d.country, d.country), `<h3>${bi(d.title) || "발명 명칭"}</h3><p class="venue">No. ${esc(d.number)} · ${esc(d.year)}</p>`),
    row: (x) => ({ title: T(x.title), sub: `${x.year} · ${COUNTRIES[x.country] || x.country} · ${x.number}` }),
  },

  awards: {
    file: "awards", heading: "새 수상", listTitle: "올린 수상", atTop: true, order: byDate,
    list: (d) => d,
    blank: () => ({ date: today().slice(0, 7), title: pair(), org: pair(), detail: pair() }),
    form: (d) => row(input("date", "연월", d.date, `type="${/^\d{4}-\d{2}-\d{2}$/.test(d.date) ? "date" : "month"}"`)) + input("title.ko", "수상명", d.title?.ko)
      + input("org.ko", "수여 기관", d.org?.ko) + area("detail.ko", "상세 내용", d.detail?.ko)
      + english(input("title.en", "Award", d.title?.en) + input("org.en", "Organization", d.org?.en) + area("detail.en", "Detail", d.detail?.en)),
    need: (d) => (!T(d.title) ? "수상명" : !d.date ? "연월" : ""),
    preview: (d) => item(esc(dot(d.date)), `<h3>${bi(d.title) || "수상명"}</h3>${T(d.org) ? `<p class="venue">${bi(d.org)}</p>` : ""}<p class="authors">${bi(d.detail)}</p>`),
    row: (x) => ({ title: T(x.title), sub: x.date }),
  },

  projects: {
    file: "projects", heading: "새 과제", movable: true, atTop: true,
    listTitle: () => `${PROJECT_GROUPS[nav.project]} 과제`,
    list: (d) => d[nav.project],
    blank: () => ({ title: pair(), sponsor: pair(), period: pair(), note: pair(), pi: false }),
    form: (d) => choose('data-nav="project"', "구분", Object.entries(PROJECT_GROUPS), nav.project)
      + input("title.ko", "과제명", d.title?.ko) + input("sponsor.ko", "지원 기관", d.sponsor?.ko)
      + input("period.ko", "기간 <small>예: 2026.03 ~ 2027.02</small>", d.period?.ko) + input("note.ko", "비고 <small>금액 등 (선택)</small>", d.note?.ko)
      + `<label class="check"><input type="checkbox" data-k="pi"${d.pi ? " checked" : ""}> 연구책임자(PI) 과제</label>`
      + english(input("title.en", "Title", d.title?.en) + input("sponsor.en", "Sponsor", d.sponsor?.en) + input("period.en", "Period", d.period?.en) + input("note.en", "Note", d.note?.en))
      + (edit && nav.project === "ongoing" ? '<p><button type="button" id="finish">이 과제를 "완료"로 옮기기</button></p>' : ""),
    need: (d) => (!T(d.title) ? "과제명" : ""),
    preview: (d) => item(d.pi ? "PI ★" : "·", `<h3>${bi(d.title) || "과제명"}</h3><p class="venue">${bi(d.sponsor)}</p><p class="period">${bi(d.period)}${T(d.note) ? ` · ${bi(d.note)}` : ""}</p>`),
    row: (x) => ({ title: T(x.title), sub: T(x.period) }),
  },

  facility: {
    file: "facility", heading: "새 장비", movable: true,
    listTitle: () => T(db.facility[nav.fgroup].title),
    list: (d) => d[nav.fgroup].items,
    blank: () => ({ id: "eq-" + stamp(), name: "", type: pair(), photo: "", features: [], specs: [] }),
    form: (d) => choose('data-nav="fgroup"', "분류", db.facility.map((g, i) => [i, T(g.title)]), nav.fgroup)
      + drop("📷 장비 사진 고르기", "image/*") + photos([d.photo]) + input("name", "모델명", d.name) + input("type.ko", "장비 종류", d.type?.ko, 'placeholder="초음파 분쇄기"')
      + linesArea("f.ko", "특징 <small>한 줄에 하나 (선택)</small>", (d.features || []).map((x) => x.ko || "").join("\n"))
      + linesArea("s.ko", "사양 <small>한 줄에 '항목: 값' (선택)</small>", (d.specs || []).map((s) => `${s.label?.ko || ""}: ${s.value?.ko || ""}`).join("\n"))
      + english(input("type.en", "Type", d.type?.en)
        + linesArea("f.en", "Features <small>한글과 같은 줄 순서</small>", (d.features || []).map((x) => x.en || "").join("\n"))
        + linesArea("s.en", "Specs <small>'Item: value' — 값이 같으면 'Item:'만</small>", (d.specs || []).map((s) => `${s.label?.en || ""}: ${s.value?.en || ""}`).join("\n"))),
    read(d) {
      d.features = zip(rawLines("f.ko"), rawLines("f.en"), (ko, en) => ({ ko, en })).filter((x) => x.ko || x.en);
      const split = (s) => { const i = s.indexOf(":"); return i < 0 ? [s.trim(), ""] : [s.slice(0, i).trim(), s.slice(i + 1).trim()]; };
      d.specs = zip(rawLines("s.ko"), rawLines("s.en"), (ko, en) => {
        const [a, b] = split(ko), [c, e] = split(en);
        return { label: { ko: a, en: c }, value: { ko: b, en: e } };
      }).filter((s) => s.label.ko || s.label.en || s.value.ko || s.value.en);
    },
    need: (d) => (!d.name ? "모델명" : !T(d.type) ? "장비 종류" : !d.photo ? "사진" : ""),
    preview: (d) => `<div class="equip-grid"><div class="equip"><span class="equip-photo">${img(d.photo)}</span><span class="equip-body"><span class="equip-type">${bi(d.type)}</span><b>${esc(d.name || "모델명")}</b></span></div></div>`
      + `<h3>${L("특징", "Features")}</h3><ul>${(d.features || []).map((x) => `<li>${bi(x)}</li>`).join("")}</ul><h3>${L("사양", "Specifications")}</h3><dl>${(d.specs || []).map((s) => `<div><dt>${bi(s.label)}</dt><dd>${bi(s.value)}</dd></div>`).join("")}</dl>`,
    row: (x) => ({ img: x.photo, title: x.name, sub: T(x.type) }),
  },

  research: {
    file: "research", movable: true,
    heading: () => `${RESEARCH[nav.research]} 추가`,
    listTitle: () => RESEARCH[nav.research],
    list: (d) => (nav.research === "previous" ? d.previous[nav.rgroup].items : d[nav.research]),
    blank: () => (nav.research === "previous" ? { name: pair(), images: [] } : pair()),
    form: (d) => choose('data-nav="research"', "구분", Object.entries(RESEARCH), nav.research)
      + (nav.research === "previous"
        ? choose('data-nav="rgroup"', "분야", db.research.previous.map((g, i) => [i, T(g.group)]), nav.rgroup)
          + drop("📷 연구 사진 (여러 장 가능)", "image/*", true) + photos(d.images || []) + input("name.ko", "연구 이름", d.name?.ko) + english(input("name.en", "Name", d.name?.en)) + input("paper", "관련 논문 링크 <small>선택</small>", d.paper, 'type="url" placeholder="https://"')
        : input("ko", "연구 주제", d.ko) + english(input("en", "Topic", d.en))),
    addImage: (d, p) => (d.images ||= []).push(p),
    removeImage: (d, i) => d.images.splice(i, 1),
    need: (d) => (!T(nav.research === "previous" ? d.name : d) ? "연구 이름" : ""),
    preview(d) {
      if (nav.research === "topics") return `<div class="chips">${withDraft(db.research.topics).map((x, i) => `<span class="chip chip-${"atel"[i % 4]}">${bi(x) || "주제"}</span>`).join("")}</div>`;
      if (nav.research === "ongoing") return `<div class="card-grid">${withDraft(db.research.ongoing).map((x, i) => `<div class="card k-${"atel"[i % 4]}"><span class="card-no">0${i + 1} / ${L("진행 중", "ONGOING")}</span><h3>${bi(x) || "주제"}</h3></div>`).join("")}</div>`;
      const g = db.research.previous[nav.rgroup];
      return `<div class="prev-grid"><div class="prev k-t"><h3>${bi(g.group)}</h3><ul class="prev-list">${withDraft(g.items).map((x) => `<li><span>${bi(x.name) || "이름"}</span>${x.paper ? ` <a class="chip-link">${L("논문 보기", "Paper")} ↗</a>` : ""}<span class="prev-thumbs">${(x.images || []).map((p) => `<a>${img(p)}</a>`).join("")}</span></li>`).join("")}</ul></div></div>`;
    },
    row: (x) => ({ img: x.images?.[0], title: T(nav.research === "previous" ? x.name : x), sub: "" }),
  },

  lectures: {
    file: "lectures", heading: "강의 자료 추가", listTitle: "이 묶음의 자료", movable: true, noImage: true,
    list(d, create) {
      const c = d[nav.term]?.courses[nav.course];
      const [ko, en] = SECTIONS[nav.section];
      let s = c?.sections.find((x) => x.title.ko === ko);
      if (!s && create && c) c.sections.push((s = { title: { ko, en }, items: [] }));
      return s?.items || [];
    },
    blank: () => ({ title: pair(), links: [{ url: "", label: pair() }] }),
    form: (d) => row(choose('data-nav="term"', "학기", db.lectures.map((t, i) => [i, `${t.year} ${T(t.term)}`]), nav.term),
      choose('data-nav="course"', "강의", db.lectures[nav.term].courses.map((c, i) => [i, T(c.name)]), nav.course),
      choose('data-nav="section"', "묶음", SECTIONS.map((s, i) => [i, s[0]]), nav.section))
      + input("title.ko", "자료 이름", d.title?.ko, 'placeholder="Lecture 9"') + drop("📎 PDF 파일 올리기 (20 MB까지)", "application/pdf")
      + input("link", "또는 파일 주소 (Dropbox 등)", d.links?.[0]?.url, "data-skip") + english(input("title.en", "File name", d.title?.en))
      + `<p class="hint">새 학기·새 강의 추가는 "고급 편집 → 강의 자료"에서 합니다.</p>`,
    read(d) {
      const rest = (d.links || []).slice(1);
      d.links = [{ ...(d.links?.[0] || { label: pair() }), url: $('#form [data-k="link"]').value.trim() }, ...rest];
    },
    need: (d) => (!T(d.title) ? "자료 이름" : !d.links?.[0]?.url ? "PDF 파일 또는 주소" : ""),
    preview: (d) => `<details class="course" open><summary><h3>${bi(db.lectures[nav.term].courses[nav.course]?.name)}</h3></summary><div class="course-body"><section><h4>${L(...SECTIONS[nav.section])}</h4><ul>${withDraft(TABS.lectures.list(db.lectures)).map((i) => `<li><a class="file-link">${bi(i.title) || "자료 이름"} <i>PDF ↗</i></a></li>`).join("")}</ul></section></div></details>`,
    row: (x) => ({ title: T(x.title), sub: x.links?.[0]?.url?.split("?")[0].split("/").pop() }),
  },

  // single settings (no list): home texts and contact details, both in site.json
  home: {
    file: "site", single: true, heading: "첫 화면 문구",
    keys: ["tagline", "recruiting", "recruitingDetail"],
    form: (d) => area("tagline.ko", "소개 문구", d.tagline?.ko) + input("recruiting.ko", "모집 안내 (짧게)", d.recruiting?.ko) + area("recruitingDetail.ko", "모집 안내 (자세히)", d.recruitingDetail?.ko)
      + english(area("tagline.en", "Tagline", d.tagline?.en) + input("recruiting.en", "Recruiting (short)", d.recruiting?.en) + area("recruitingDetail.en", "Recruiting (detail)", d.recruitingDetail?.en))
      + `<p class="hint">첫 화면의 소식·논문·숫자는 각 메뉴에 올리면 자동으로 바뀝니다.</p>`,
    need: (d) => (!T(d.tagline) ? "소개 문구" : ""),
    preview: (d) => `<p class="eyebrow">ATEL</p><h2>Advanced Thermal Energy Laboratory</h2><p class="hero-lead" style="color:inherit">${bi(d.tagline)}</p><p><b>${bi(d.recruiting)}</b></p><p>${bi(d.recruitingDetail)}</p>`,
  },
  contact: {
    file: "site", single: true, heading: "문의·찾아오는 길",
    keys: ["email", "department", "scholar", "location"],
    form: (d) => input("email", "교수 이메일", d.email, 'type="email"') + input("department", "학과 사이트 주소", d.department, 'type="url"') + input("scholar", "Google Scholar 주소", d.scholar, 'type="url"')
      + input("location.name.ko", "장소 이름", d.location?.name?.ko) + input("location.room.ko", "호실", d.location?.room?.ko) + input("location.address.ko", "주소", d.location?.address?.ko) + input("location.query", "지도 검색어", d.location?.query)
      + english(input("location.name.en", "Place", d.location?.name?.en) + input("location.room.en", "Room", d.location?.room?.en) + input("location.address.en", "Address", d.location?.address?.en)),
    need: (d) => (!d.email ? "이메일" : ""),
    preview: (d) => `<div class="contact-card"><div class="contact-row"><span>${L("교수 이메일", "Professor e-mail")}</span><div><a class="chip-link">${esc(d.email)}</a></div></div><div class="contact-row"><span>${L("학과 사이트", "Department website")}</span><div><a class="chip-link">${esc(d.department)}</a></div></div><div class="contact-row"><span>${L("찾아오는 길", "Location")}</span><div><b>${bi(d.location?.name)}</b><br>${bi(d.location?.room)}<br>${bi(d.location?.address)}</div></div></div>`,
  },
};

// the same menu as the website
const MENU = [
  ["🏠", "홈", ["home"]], ["🔬", "연구", ["research"]], ["👥", "구성원", ["people"]],
  ["🏆", "성과", ["publications", "conferences", "patents", "awards", "projects"]],
  ["📰", "소식", ["news"]], ["🧰", "더보기", ["facility", "gallery", "lectures"]], ["✉️", "문의", ["contact"]],
];
const NAMES = { publications: "논문", conferences: "학회", patents: "특허", awards: "수상", projects: "과제", facility: "장비", gallery: "갤러리", lectures: "강의" };

const def = () => TABS[tab];
const text = (v) => (typeof v === "function" ? v() : v);
const listOf = (data, create) => def().list(data, create);

// ---------- form ----------
function renderForm() {
  $("#form").innerHTML = `<h3>${def().single ? text(def().heading) : edit ? "수정하기" : text(def().heading)}</h3>` + def().form(draft)
    + `<div class="actions">${edit || def().single ? '<button type="button" id="cancel">되돌리기</button>' : ""}<button class="primary">홈페이지에 올리기</button></div>`;
}

function readForm() {
  for (const el of $$("#form [data-k]")) {
    if (el.hasAttribute("data-skip")) continue;
    const path = el.dataset.k.split(".");
    const last = path.pop();
    let o = draft;
    for (const k of path) o = o[k] ||= {};
    if (el.type === "checkbox") o[last] = el.checked;
    else if (el.hasAttribute("data-num")) { if (el.value === "") delete o[last]; else o[last] = Number(el.value); }
    else o[last] = el.value.trim();
  }
  def().read?.(draft);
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
      if (!T(draft.title)) draft.title.ko = file.name.replace(/\.pdf$/i, "");
      continue;
    }
    if (!$("#form .drop")) return toast("이 메뉴에는 사진을 넣는 곳이 없어요.", true);
    if (!file.type.startsWith("image/")) { toast("사진 파일만 올릴 수 있어요.", true); continue; }
    let up;
    try { up = await shrinkImage(file); } catch { toast(`${file.name}: 이 형식은 읽을 수 없어요. JPG나 PNG로 저장해 주세요.`, true); continue; }
    uploads.push(up);
    if (def().addImage) def().addImage(draft, up.path);
    else draft[def().file_ || "photo"] = up.path;
  }
  renderForm(); renderPreview();
}

// ---------- preview ----------
const view = { width: "pc", lang: "ko" };
function renderPreview() {
  const frame = $("#pv"), doc = frame.contentDocument;
  if (!doc?.body?.dataset.ready) return;
  doc.documentElement.classList.toggle("lang-en", view.lang === "en");
  doc.body.innerHTML = `<div style="padding:20px">${def().preview(draft)}</div>`;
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
  frame.onload = () => {
    frame.contentDocument.body.dataset.ready = "1";
    frame.contentDocument.addEventListener("load", fit, true); // images change the height after they load
    renderPreview();
  };
  frame.srcdoc = `<!doctype html><html lang="ko"><head><link rel="stylesheet" href="../css/style.css"><style>*{animation:none!important;transition:none!important}body{background:#f6f7fa;overflow:hidden}img{max-width:100%}</style></head><body></body></html>`;
  addEventListener("resize", () => frame.contentDocument?.body?.dataset.ready && fit());
}

// ---------- list of existing entries ----------
function renderList() {
  const d = def();
  if (d.single) { $("#list-title").textContent = ""; $("#list").innerHTML = ""; return; }
  const items = listOf(db[d.file]);
  const shown = (d.order ? d.order(items) : items.map((x, i) => [x, i])).filter(([x]) => !d.filter || d.filter(x));
  $("#list-title").textContent = `${text(d.listTitle)} (${shown.length})`;
  $("#list").innerHTML = shown.map(([x, i]) => {
    const r = d.row(x);
    const move = d.movable ? `<button type="button" data-move="-1" data-i="${i}" aria-label="위로">↑</button><button type="button" data-move="1" data-i="${i}" aria-label="아래로">↓</button>` : "";
    return `<div class="entry">${d.noImage ? "" : r.img ? `<img src="${esc(src(r.img))}" alt="" loading="lazy">` : '<div class="noimg"></div>'}<div class="t">${esc(r.title)}<small>${esc(r.sub)}</small></div>${move}<button type="button" data-edit="${i}">수정</button><button type="button" data-del="${i}">삭제</button></div>`;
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
const pickKeys = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
function reset() {
  edit = null; uploads = [];
  draft = def().single ? clone(pickKeys(db.site, def().keys)) : def().blank();
  renderForm(); renderPreview(); renderList();
}
let saving = false;
async function save(change, files, message, done) {
  if (saving) return;
  saving = true;
  $$("#app button").forEach((b) => (b.disabled = true));
  toast("저장하는 중입니다…");
  const file = def().file;
  try {
    db[file] = await commit(file, change, files, message);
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
const DONE = "올렸습니다. 1~2분 뒤 홈페이지에 반영됩니다.";

function submit() {
  readForm();
  const d = def();
  const value = clean(clone(draft));
  const need = d.need(value);
  if (need) return toast(`${need}을(를) 확인해 주세요.`, true);
  if (d.single) {
    const before = clone(pickKeys(db.site, d.keys));
    return save((data) => {
      if (!same(pickKeys(data, d.keys), before)) throw new Error(GONE);
      Object.assign(data, value);
    }, [], `관리 화면: ${tab} 수정`, DONE);
  }
  const entries = d.entries && !edit ? d.entries(value) : [value];
  delete value.all;
  const used = JSON.stringify(entries);
  const original = edit?.original;
  save(
    (data) => {
      const list = listOf(data, true);
      if (original) list[indexIn(list, original)] = value;
      else if (d.atTop) list.unshift(...entries);
      else list.push(...entries);
    },
    uploads.filter((u) => used.includes(u.path)),
    `관리 화면: ${tab} ${original ? "수정" : "추가"}`,
    DONE
  );
}

function renderMenu() {
  const group = MENU.find((m) => m[2].includes(tab));
  $("#tabs").innerHTML = MENU.map((m) => `<button type="button" data-tab="${m[2][0]}" class="${m === group ? "on" : ""}">${m[0]}<span>${m[1]}</span></button>`).join("");
  $("#subtabs").innerHTML = group[2].length > 1 ? group[2].map((t) => `<button type="button" data-tab="${t}" class="${t === tab ? "on" : ""}">${NAMES[t]}</button>`).join("") : "";
}
function switchTab(name) {
  tab = name;
  renderMenu();
  reset();
}
async function start() {
  $("#login").hidden = true;
  try {
    const sha = await headSha();
    const all = await Promise.all(FILES.map((name) => readJson(name, sha)));
    FILES.forEach((name, i) => (db[name] = all[i]));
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

$("#login form").addEventListener("submit", (e) => { e.preventDefault(); token = $("#token").value.trim(); $("#token").value = ""; start(); });
$("#logout").addEventListener("click", () => { localStorage.removeItem(TOKEN_KEY); location.reload(); });
for (const id of ["#tabs", "#subtabs"]) $(id).addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) switchTab(b.dataset.tab); });
const form = $("#form");
form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
form.addEventListener("input", (e) => { if (e.target.type !== "file" && !e.target.dataset.nav) { readForm(); renderPreview(); } });
form.addEventListener("change", (e) => {
  if (e.target.type === "file") return void (readForm(), addFiles([...e.target.files]));
  const key = e.target.dataset.nav;
  if (!key) return;
  nav[key] = ["group", "project", "research"].includes(key) ? e.target.value : Number(e.target.value);
  if (key === "term") nav.course = 0;
  reset();
});
form.addEventListener("click", (e) => {
  if (e.target.id === "cancel") return reset();
  if (e.target.id === "finish") {
    const original = edit.original;
    if (!confirm('저장된 내용 그대로 "완료" 과제로 옮길까요?')) return;
    return save((data) => data.completed.unshift(...data.ongoing.splice(indexIn(data.ongoing, original), 1)), [], "관리 화면: 과제 완료 처리", DONE);
  }
  const r = e.target.dataset.remove;
  if (r === undefined) return;
  readForm();
  if (def().removeImage) def().removeImage(draft, Number(r));
  else draft[def().file_ || "photo"] = "";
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
  const items = listOf(db[def().file]);
  if (b.dataset.edit !== undefined) {
    const original = clone(items[b.dataset.edit]);
    edit = { original }; draft = clone(original); uploads = [];
    renderForm(); renderPreview();
    form.scrollIntoView({ behavior: "smooth" });
  } else if (b.dataset.del !== undefined) {
    const original = clone(items[b.dataset.del]);
    if (!confirm(`"${def().row(original).title}" 항목을 삭제할까요?
관리 화면에서 올린 사진·파일도 함께 지워집니다.`)) return;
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

// Zero-dependency static site generator. Usage: node build.js  ->  dist/
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const BUILD = Date.now().toString(36); // cache-buster for css/js so embedded copies never use stale assets
const DIST = path.join(ROOT, "dist");

// ---------- content loading ----------
// Content is edited through /admin (public/admin). Translatable fields are stored there as {ko, en}.
const TRANSLATABLE = {
  "awards.json": ["*.title", "*.org", "*.detail"],
  "gallery.json": ["*.title"],
  "lectures.json": ["*.term", "*.courses.*.name"],
  "news.json": ["*.title", "*.lines.*", "*.links.*.label"],
  "patents.json": ["*.title"],
  "people.json": ["pi.keywords.*", "pi.experience.*.role", "pi.experience.*.org", "pi.experience.*.period", "pi.education.*.role", "pi.education.*.org", "pi.education.*.period", "graduate.*.topic", "undergraduate.*.topic", "alumni.*.note", "alumni.*.affiliation", "alumni.*.position"],
  "projects.json": ["ongoing.*.title", "ongoing.*.sponsor", "ongoing.*.period", "ongoing.*.note", "completed.*.title", "completed.*.sponsor", "completed.*.period", "completed.*.note"],
  "publications.json": ["*.metric", "*.press.*.label"],
  "research.json": ["topics.*", "ongoing.*", "previous.*.group", "previous.*.items.*.name"],
};
// A string that also carries its translation pair, so templates can keep treating the field as text.
class Tx extends String {
  constructor(pair) { super(pair.en || pair.ko || ""); this.pair = pair; }
}
function wrap(node, parts) {
  const [key, ...rest] = parts;
  if (!node || typeof node !== "object") return;
  for (const k of key === "*" ? Object.keys(node) : [key]) {
    if (rest.length) wrap(node[k], rest);
    else if (node[k] && typeof node[k] === "object") node[k] = node[k].ko || node[k].en ? new Tx(node[k]) : "";
  }
}
// The editor stores uploads as "/assets/..."; pages use relative "assets/...".
const relative = (k, v) => (typeof v === "string" && v.startsWith("/assets/") ? v.slice(1) : v);
const read = (f) => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, "data", f), "utf8"), relative);
  (TRANSLATABLE[f] || []).forEach((p) => wrap(data, p.split(".")));
  return data;
};

const site = { ...read("site.json"), nav: read("nav.json") };
const research = read("research.json");
const people = read("people.json");
const pubs = read("publications.json");
const news = read("news.json");
const patents = read("patents.json");
const projects = read("projects.json");
const lectures = read("lectures.json");
const awards = read("awards.json");
const gallery = read("gallery.json");
const facility = read("facility.json");
const i18n = read("i18n.json");

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// string -> same in both languages; {ko,en} -> two spans toggled by CSS on <html class="lang-en">
const t = (o) => (typeof o === "string" || o instanceof String ? esc(o) : !o.ko || !o.en ? esc(o.ko || o.en || "") : `<span data-l="ko">${esc(o.ko)}</span><span data-l="en">${esc(o.en)}</span>`);
const L = (ko, en) => t({ ko, en });
// tr(): translate a data string via data/i18n.json (exact match). "Title:"/"Topic:" prefixes are handled; unknown strings stay as-is in both languages.
const trPair = (s) => {
  if (i18n[s]) return i18n[s];
  return null;
};
const tr = (s) => {
  if (s === undefined || s === null) return "";
  if (s instanceof Tx) return t(s.pair);
  if (typeof s === "object") return t(s);
  const p = trPair(s);
  if (p) return t(p);
  return esc(s);
};
const trText = (s) => { const p = trPair(s); return p ? p.en : s; };
const dot = (d) => String(d).replace(/-/g, ".");
const yearOf = (x) => String(x.year ?? x.date).slice(0, 4);
const hl = (authors) => esc(authors).replace(/(Seungtae Oh)/g, "<b>$1</b>");
const link = (url, label) => (url ? `<a class="chip-link" href="${esc(url)}" target="_blank" rel="noopener">${tr(label)} ↗</a>` : "");
const COLORS = ["a", "t", "e", "l"];

// "ATEL" coloured by letter; Advanced Thermal Energy Laboratory with coloured initials
const atel = `<span class="c-a">A</span><span class="c-t">T</span><span class="c-e">E</span><span class="c-l">L</span>`;

function groupBy(list, keyFn, sortDesc = true) {
  const m = new Map();
  list.forEach((x) => { const k = keyFn(x); (m.get(k) || m.set(k, []).get(k)).push(x); });
  const keys = [...m.keys()].sort();
  if (sortDesc) keys.reverse();
  return keys.map((k) => ({ label: k, items: m.get(k) }));
}

// Collapsible groups. First `openCount` groups start expanded.
let accId = 0;
function accordion(groups, render, { openCount = 1, unit = { ko: "건", en: "items" }, grid = false } = {}) {
  if (!groups.length) return `<p class="empty">${L("등록된 항목이 없습니다.", "No entries yet.")}</p>`;
  const tools = `<div class="acc-tools"><button type="button" data-acc="open">${L("모두 펼치기", "Expand all")}</button><button type="button" data-acc="close">${L("모두 접기", "Collapse all")}</button></div>`;
  const body = groups.map((g, i) => {
    const id = `acc-${++accId}`;
    const open = i < openCount;
    return `<section class="acc${open ? " is-open" : ""}">
  <h2 class="acc-title"><button class="acc-head" type="button" aria-expanded="${open}" aria-controls="${id}"><span class="acc-label">${tr(g.label)}</span><span class="acc-count">${g.items.length} ${t(unit)}</span><i class="acc-ico" aria-hidden="true"></i></button></h2>
  <div class="acc-body" id="${id}" role="region"><div class="acc-inner">${grid ? `<div class="photo-grid">${g.items.map(render).join("")}</div>` : g.items.map(render).join("")}</div></div>
</section>`;
  }).join("");
  return `<div class="acc-wrap">${tools}${body}</div>`;
}

// ---------- layout ----------
function layout({ file, title, body, splash = false }) {
  const cur = (n) => (n.href === file || (n.sub || []).some((s) => s.href === file) ? ' aria-current="page"' : "");
  const nav = site.nav
    .map((n) =>
      n.sub
        ? `<div class="nav-item has-sub"><a href="${n.href}"${cur(n)}>${t(n.label)}</a><div class="nav-sub">${n.sub.map((s) => `<a href="${s.href}"${s.href === file ? ' aria-current="page"' : ""}>${t(s.label)}</a>`).join("")}</div></div>`
        : `<a href="${n.href}"${cur(n)}>${t(n.label)}</a>`
    )
    .join("");
  // On narrow screens the dropdowns are replaced by a tab row for the current group
  const group = site.nav.find((n) => (n.sub || []).some((s) => s.href === file));
  const subTabs = group ? `<nav class="sub-tabs" aria-label="Section">${group.sub.map((s) => `<a href="${s.href}"${s.href === file ? ' aria-current="page"' : ""}>${t(s.label)}</a>`).join("")}</nav>` : "";
  const splashHtml = splash
    ? `<div class="splash" id="splash" aria-label="Start screen">
    <div class="splash-glow" aria-hidden="true"></div>
    <h1 class="splash-title" aria-label="ATEL">${[...("ATEL")].map((c, i) => `<span class="c-${COLORS[i]}" style="--i:${i}">${c}</span>`).join("")}</h1>
    <p class="splash-sub">${esc(site.fullName)}</p>
    <p class="splash-sub2">${t(site.university)}</p>
    <div class="logo-plate"><img src="${site.logo}" alt="${esc(site.fullName)} (ATEL) · BK21 FOUR" width="1294" height="215"></div>
    <button class="splash-enter" type="button"><span>${L("스크롤하거나 탭하여 입장", "Scroll or tap to enter")}</span><i aria-hidden="true"></i></button>
  </div>`
    : "";
  return `<!doctype html>
<html lang="ko" class="js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(site.fullName)} (ATEL), ${esc(site.affiliation.en)}">
<title>${esc(title)} | ${esc(site.name)}</title>
<link rel="stylesheet" href="css/style.css?v=${BUILD}">
<script>try{if(window.self!==window.top)document.documentElement.classList.add("in-frame")}catch(e){document.documentElement.classList.add("in-frame")}</script>
<script>try{document.documentElement.classList.add(${splash ? '(sessionStorage.getItem("atel-splash-seen")||window.self!==window.top)?"splash-seen":"splash-lock"' : '"x"'})}catch(e){document.documentElement.classList.add("splash-lock")}</script>
<script src="js/main.js?v=${BUILD}" defer></script>
</head>
<body>
<noscript><style>.splash{display:none!important}html.splash-lock,html.splash-lock body{overflow:auto!important}.reveal{opacity:1!important;transform:none!important}</style></noscript>
${splashHtml}
<div class="progress" aria-hidden="true"></div>
<a class="skip-link" href="#main">${L("본문 바로가기", "Skip to content")}</a>
<header class="site-header">
  <a class="brand" href="index.html" aria-label="ATEL home"><img class="brand-logo" src="assets/logo-transparent.png" alt="${esc(site.fullName)} (ATEL) · BK21 FOUR" width="1294" height="215"></a>
  <nav id="site-nav" class="site-nav" aria-label="Main">${nav}</nav>
  ${subTabs}
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <div><div class="logo-plate logo-plate-sm"><img src="${site.logo}" alt="${esc(site.fullName)} (ATEL) · BK21 FOUR" width="1294" height="215" loading="lazy"></div><p>${esc(site.fullName)}<br>${t(site.affiliation)}<br>${t(site.location.address)}<br>${t(site.location.room)}</p></div>
  <p><a href="mailto:${esc(site.email)}">${esc(site.email)}</a><br><a href="${esc(site.scholar)}" target="_blank" rel="noopener">Google Scholar ↗</a></p>
  <span class="copyright">© ATEL · ${t(site.university)}</span>
</footer>
</body>
</html>
`;
}

const pageHero = (eyebrow, h1) => `<section class="page-hero"><div class="page-hero-bg" aria-hidden="true"></div><p class="eyebrow">${tr(eyebrow)}</p><h1>${t(h1)}</h1></section>`;
const kicker = (n, label) => `<div class="section-kicker"><span>${n}</span><span>${tr(label)}</span></div>`;
const stats = (items) => `<section class="section-wrap stats reveal">${items.map(([n, l, c], i) => `<div class="stat s-${c || COLORS[i % 4]}"><b class="stat-num" data-count="${n}">0</b><span>${t(l)}</span></div>`).join("")}</section>`;
const joinBand = `<section class="join-band"><div class="join-bg" aria-hidden="true"></div><div class="section-wrap join-inner reveal">${kicker("→", "JOIN ATEL")}<h2>${L("함께 연구할 동료를 기다립니다.", "We are looking for new teammates.")}</h2><p>${t(site.recruitingDetail)}</p><a class="button" href="contact.html">${L("문의하기", "Contact us")} ↗</a></div></section>`;

// ---------- item renderers ----------
const pubItem = (p) => `<article class="item pub">
  <span class="item-no">${p.no ? "#" + p.no : "·"}</span>
  <div class="item-main">
    <h3>${esc(p.title)}</h3>
    <p class="authors">${hl(p.authors)}</p>
    <p class="venue"><em>${esc(p.venue)}</em>, ${p.year}${p.metric ? ` <span class="metric">${tr(p.metric)}</span>` : ""}</p>
    <p class="links">${link(p.url, "Paper")}${(p.press || []).map((x) => link(x.url, x.label)).join("")}</p>
  </div>
  ${p.figure ? `<a class="pub-fig" href="${esc(p.figure)}" data-gallery="pubs" data-caption="${esc(p.title)}"><img src="${esc(p.figure)}" alt="${esc(p.title)}" loading="lazy"></a>` : ""}
</article>`;

const patentItem = (p) => `<article class="item">
  <span class="item-no">${tr(p.country)}</span>
  <div class="item-main"><h3>${tr(p.title)}</h3><p class="venue">No. ${esc(p.number)} · ${p.year}</p></div>
</article>`;

const projectItem = (p) => `<article class="item">
  <span class="item-no">${p.pi ? "PI ★" : "·"}</span>
  <div class="item-main"><h3>${tr(p.title)}</h3><p class="venue">${tr(p.sponsor)}</p><p class="period">${tr(p.period)}${p.note ? ` · ${tr(p.note)}` : ""}</p></div>
</article>`;

const awardItem = (a) => `<article class="item">
  <span class="item-no">${dot(a.date)}</span>
  <div class="item-main"><h3>${tr(a.title)}</h3>${a.org ? `<p class="venue">${tr(a.org)}</p>` : ""}<p class="authors">${tr(a.detail)}</p></div>
</article>`;

const TAGS = { paper: L("논문", "Paper"), award: L("수상", "Award"), grant: L("연구비", "Grant"), member: L("구성원", "Member"), talk: L("강연", "Talk"), conference: L("학회", "Conference"), position: L("직위", "Position"), news: L("소식", "News") };
// lightbox captions are plain text, so the Korean one travels in its own attribute
const koText = (v) => (tr(v).match(/data-l="ko">(.*?)<\/span>/) || [])[1] || tr(v);
const newsItem = (n) => `<article class="item news-item tag-${n.tag}">
  <span class="item-no">${dot(n.date)}</span>
  <div class="item-main"><p class="tag">${TAGS[n.tag] || n.tag}</p><h3>${tr(n.title)}</h3>
  <ul>${(n.lines || []).map((l) => `<li>${tr(l)}</li>`).join("")}</ul>
  ${(n.images || []).length ? `<div class="thumbs">${n.images.map((s) => `<a href="${esc(s)}" data-gallery="news-${n.date}-${esc(n.title)}" data-caption="${esc(dot(n.date) + " · " + n.title)}" data-caption-ko="${dot(n.date)} · ${koText(n.title)}"><img src="${esc(s)}" alt="" loading="lazy"></a>`).join("")}</div>` : ""}
  ${(n.links || []).length ? `<p class="links">${n.links.map((x) => link(x.url, x.label)).join("")}</p>` : ""}</div>
</article>`;

const sortedNews = [...news].sort((a, b) => b.date.localeCompare(a.date));
const journals = pubs.filter((p) => p.type === "journal");
const confs = pubs.filter((p) => p.type === "conference");
const members = people.graduate.length + people.undergraduate.length;

// ---------- pages ----------
const pages = {};

pages["index.html"] = layout({
  file: "index.html",
  title: "Home",
  splash: true,
  body: `<section class="hero" id="hero">
  <div class="hero-bg" aria-hidden="true"><i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i><i class="blob b4"></i><i class="grain"></i><i class="glow"></i></div>
  <div class="hero-copy">
    <p class="eyebrow">${t(site.university)} · ${L("기계자동차공학부", "Mechanical & Automotive Engineering")}</p>
    <h1 class="hero-title" aria-label="${esc(site.fullName)}">
      <span class="w" style="--i:0"><span class="c-a">A</span>dvanced</span>
      <span class="w" style="--i:1"><span class="c-t">T</span>hermal</span>
      <span class="w" style="--i:2"><span class="c-e">E</span>nergy</span>
      <span class="w" style="--i:3"><span class="c-l">L</span>aboratory</span>
    </h1>
    <p class="hero-lead">${t(site.tagline)}</p>
    <div class="button-row"><a class="button" href="research.html">${L("연구 분야 보기", "Explore research")} ↗</a><a class="text-link" href="contact.html">${L("연구실 문의", "Contact")} →</a></div>
    <a class="recruit-badge" href="contact.html"><span class="recruit-dot" aria-hidden="true"></span>${t(site.recruiting)}</a>
  </div>
  <div class="hero-index"><span>ATEL</span><span>RESEARCH / ENERGY / THERMAL</span></div>
</section>

<div class="marquee" aria-hidden="true"><div class="marquee-track">${[...research.topics, ...research.topics, ...research.topics].map((x, i) => `<span class="m-${COLORS[i % 4]}">${tr(x)}</span>`).join("")}</div></div>

${stats([[journals.length, { ko: "저널 논문", en: "Journal articles" }, "a"], [patents.length, { ko: "등록 특허", en: "Registered patents" }, "t"], [projects.ongoing.length + projects.completed.length, { ko: "연구 과제", en: "Projects" }, "e"], [members, { ko: "구성원", en: "Members" }, "l"]])}

<section class="section-wrap reveal">
  <div class="section-heading"><div>${kicker("01", "WHAT WE STUDY")}<h2>${L("연구", "Research")}</h2></div><a class="arrow-link" href="research.html">${L("전체 보기", "See all")} ↗</a></div>
  <div class="card-grid">
    ${research.ongoing.map((r, i) => `<a class="card k-${COLORS[i % 4]}" href="research.html#ongoing"><span class="card-no">0${i + 1} / ${L("진행 중", "ONGOING")}</span><h3>${tr(r)}</h3><span class="card-arrow" aria-hidden="true">↗</span></a>`).join("")}
  </div>
</section>

<section class="section-wrap reveal">
  <div class="section-heading"><div>${kicker("02", "LATEST UPDATES")}<h2>${L("연구실 소식", "Lab News")}</h2></div><a class="arrow-link" href="news.html">${L("소식 더 보기", "More news")} ↗</a></div>
  <div class="card-grid">
    ${sortedNews.filter((n) => n.date >= "2026").slice(0, 3).map((n, i) => `<a class="card k-${COLORS[i % 4]} news-card" href="news.html"><span class="card-no">${dot(n.date)} · ${TAGS[n.tag]}</span><h3>${tr(n.title)}</h3><p>${tr((n.lines || [])[0])}</p></a>`).join("")}
  </div>
</section>

<section class="section-wrap reveal">
  <div class="section-heading"><div>${kicker("03", "SELECTED WORK")}<h2>${L("최근 논문", "Recent Publications")}</h2></div><a class="arrow-link" href="publications.html">${L("논문 전체 보기", "All publications")} ↗</a></div>
  <div class="list">${journals.slice(0, 3).map(pubItem).join("")}</div>
</section>
${joinBand}`
});

pages["research.html"] = layout({
  file: "research.html",
  title: "Research",
  body: `${pageHero("RESEARCH / ATEL", { ko: "연구 분야", en: "Research" })}
<section class="section-wrap reveal">
  ${kicker("01", "MAIN RESEARCH TOPICS")}
  <div class="chips">${research.topics.map((x, i) => `<span class="chip chip-${COLORS[i % 4]}">${tr(x)}</span>`).join("")}</div>
</section>
<section class="section-wrap reveal" id="ongoing">
  ${kicker("02", "ONGOING RESEARCH")}
  <div class="card-grid">${research.ongoing.map((r, i) => `<div class="card k-${COLORS[i % 4]}"><span class="card-no">0${i + 1} / ${L("진행 중", "ONGOING")}</span><h3>${tr(r)}</h3></div>`).join("")}</div>
</section>
<section class="section-wrap reveal">
  ${kicker("03", "PREVIOUS RESEARCH")}
  <div class="prev-grid">${research.previous.map((g, i) => `<div class="prev k-${COLORS[(i * 2 + 1) % 4]}"><h3>${tr(g.group)}</h3>${g.image ? `<a class="prev-hero" href="${esc(g.image)}" data-gallery="research" data-caption="${esc(g.group)}" data-caption-ko="${koText(g.group)}"><img src="${esc(g.image)}" alt="${esc(g.group)}" loading="lazy"></a>` : ""}<ul class="prev-list">${g.items.map((x) => `<li><span>${tr(x.name)}</span>${x.paper ? ` ${link(x.paper, { ko: "논문 보기", en: "Paper" })}` : ""}${(x.images || []).length ? `<span class="prev-thumbs">${x.images.map((s) => `<a href="${esc(s)}" data-gallery="research" data-caption="${esc(g.group + " · " + x.name)}" data-caption-ko="${koText(g.group)} · ${koText(x.name)}"><img src="${esc(s)}" alt="${esc(x.name)}" loading="lazy"></a>`).join("")}</span>` : ""}</li>`).join("")}</ul></div>`).join("")}</div>
</section>
${joinBand}`
});

const avatar = (p, big = "") => p.photo ? `<img class="avatar photo ${big}" src="${esc(p.photo)}" alt="${esc(p.name)}" loading="lazy">` : `<div class="avatar ${big}" aria-hidden="true">${esc(p.name[0])}</div>`;
const mail = (e) => (e ? `<a class="mail" href="mailto:${esc(e)}">${esc(e)}</a>` : "");
const person = (p, i, kind) => `<div class="person k-${COLORS[i % 4]}">${avatar(p)}<h3>${esc(p.name)}</h3><p class="role">${kind}</p><p class="topic">${tr(p.topic)}</p>${mail(p.email)}</div>`;
const timeline = (arr) => `<ol class="timeline">${arr.map((x) => `<li><span class="tl-period">${tr(x.period)}</span><div><b>${tr(x.role)}</b><p>${tr(x.org)}</p></div></li>`).join("")}</ol>`;
pages["people.html"] = layout({
  file: "people.html",
  title: "People",
  body: `${pageHero("PEOPLE / ATEL", { ko: "구성원", en: "Our People" })}
<section class="section-wrap reveal">
  ${kicker("01", "PRINCIPAL INVESTIGATOR")}
  <div class="pi">
    <div class="pi-head">${people.pi.photo ? `<img class="avatar photo avatar-lg" src="${esc(people.pi.photo)}" alt="${esc(people.pi.name.en)}">` : `<div class="avatar avatar-lg k-a" aria-hidden="true">${esc(people.pi.name.en[0])}</div>`}
      <div><h2>${t(people.pi.name)}</h2><p class="role">${t(people.pi.title)}</p><p class="venue">${t(site.affiliation)}</p>
      <p class="links"><a class="chip-link" href="mailto:${esc(site.email)}">${esc(site.email)}</a>${link(site.scholar, "Google Scholar")}</p>
      <div class="chips">${people.pi.keywords.map((x, i) => `<span class="chip chip-${COLORS[i % 4]}">${tr(x)}</span>`).join("")}</div></div></div>
    <div class="pi-cols"><div><h3>${L("경력", "Professional Experience")}</h3>${timeline(people.pi.experience)}</div><div><h3>${L("학력", "Education")}</h3>${timeline(people.pi.education)}</div></div>
  </div>
</section>
<section class="section-wrap reveal">
  ${kicker("02", "MEMBERS")}
  <h2 class="sub">${L("대학원생", "Graduate students")}</h2>
  <div class="people-grid">${people.graduate.map((p, i) => person(p, i, tr("Graduate Student"))).join("")}</div>
  <h2 class="sub">${L("학부연구생", "Undergraduate students")}</h2>
  <div class="people-grid">${people.undergraduate.map((p, i) => person(p, i + 2, tr("Undergraduate Student"))).join("")}</div>
  <h2 class="sub">${L("졸업생", "Alumni")}</h2>
  <div class="people-grid">${people.alumni.map((p, i) => `<div class="person k-${COLORS[i % 4]}">${avatar(p)}<h3>${esc(p.name)}</h3><p class="role">${tr(p.note)}</p><p class="topic">${tr(p.affiliation)}<br>${tr(p.position)}</p>${mail(p.email)}</div>`).join("")}</div>
</section>`
});

pages["publications.html"] = layout({
  file: "publications.html",
  title: "Publications",
  body: `${pageHero("ACHIEVEMENTS / ATEL", { ko: "논문", en: "Publications" })}
${stats([[journals.length, { ko: "저널 논문", en: "Journal articles" }, "a"], [patents.length, { ko: "특허", en: "Patents" }, "t"], [new Set(journals.map((p) => p.year)).size, { ko: "게재 연도 수", en: "Publication years" }, "e"]])}
<section class="section-wrap"><p class="note">${L("† 제1저자 · * 교신저자", "† First author · * Corresponding author")}</p>${accordion(groupBy(journals, yearOf), pubItem, { unit: { ko: "편", en: "papers" } })}</section>`
});

pages["conferences.html"] = layout({
  file: "conferences.html",
  title: "Conferences",
  body: `${pageHero("ACHIEVEMENTS / ATEL", { ko: "학회 발표", en: "Conferences" })}
<section class="section-wrap">${accordion(groupBy(confs, yearOf), pubItem, { openCount: 2, unit: { ko: "건", en: "talks" } })}</section>`
});

pages["patents.html"] = layout({
  file: "patents.html",
  title: "Patents",
  body: `${pageHero("ACHIEVEMENTS / ATEL", { ko: "특허", en: "Patents" })}
${stats([[patents.length, { ko: "등록 특허", en: "Registered" }, "a"], [patents.filter((p) => p.country === "South Korea").length, { ko: "국내", en: "Korea" }, "t"], [patents.filter((p) => p.country !== "South Korea").length, { ko: "해외", en: "International" }, "e"]])}
<section class="section-wrap">${accordion(groupBy(patents, yearOf), patentItem, { openCount: 2 })}</section>`
});

pages["awards.html"] = layout({
  file: "awards.html",
  title: "Awards",
  body: `${pageHero("ACHIEVEMENTS / ATEL", { ko: "수상", en: "Awards" })}
<section class="section-wrap">${accordion(groupBy(awards, yearOf), awardItem, { openCount: 2 })}</section>`
});

pages["projects.html"] = layout({
  file: "projects.html",
  title: "Projects",
  body: `${pageHero("ACHIEVEMENTS / ATEL", { ko: "연구 과제", en: "Projects" })}
<section class="section-wrap"><p class="note">${L("★ PI : 연구책임자", "★ PI : Principal Investigator")}</p>${accordion(
    [{ label: "On-going", items: projects.ongoing }, { label: "Completed", items: projects.completed }],
    projectItem,
    { openCount: 1, unit: { ko: "건", en: "projects" } }
  )}</section>`
});

pages["news.html"] = layout({
  file: "news.html",
  title: "News",
  body: `${pageHero("NEWS / ATEL", { ko: "연구실 소식", en: "Lab News" })}
<section class="section-wrap">${accordion(groupBy(sortedNews, yearOf), newsItem, { openCount: 1 })}</section>`
});

// Lectures: semester accordion > one dropdown per course > file links
const fileLink = (url, label) => `<a class="file-link" href="${esc(url)}" target="_blank" rel="noopener">${label} <i aria-hidden="true">PDF ↗</i></a>`;
const lectureRow = (i) => {
  const links = i.links || [];
  const body = links.length === 0
    ? `<span class="file-none">${tr(i.title)} <i>${L("자료 없음", "No file")}</i></span>`
    : links.length === 1
      ? fileLink(links[0].url, tr(i.title))
      : `<span class="file-title">${tr(i.title)}</span><span class="file-chips">${links.map((l) => fileLink(l.url, t(l.label || {}))).join("")}</span>`;
  return `<li>${body}</li>`;
};
const courseBlock = (c) => `<details class="course">
  <summary><h3>${tr(c.name)}</h3><span class="course-count">${c.sections.reduce((n, s) => n + (s.items || []).reduce((m, i) => m + (i.links || []).length, 0), 0)} ${L("개 자료", "files")}</span></summary>
  <div class="course-body">${c.sections.map((s) => `<section><h4>${t(s.title)}</h4><ul>${(s.items || []).map(lectureRow).join("")}</ul></section>`).join("")}</div>
</details>`;
pages["lectures.html"] = layout({
  file: "lectures.html",
  title: "Lectures",
  body: `${pageHero("LECTURES / ATEL", { ko: "강의", en: "Lectures" })}
<section class="section-wrap">${accordion(
    groupBy(lectures, yearOf),
    (l) => `<div class="term"><p class="item-no">${tr(l.term)}</p>${l.courses.map(courseBlock).join("")}</div>`,
    { openCount: 1, unit: { ko: "학기", en: "term" } }
  )}</section>`
});

const loc = site.location;
const q = encodeURIComponent(loc.query);
const locationBlock = `<section class="section-wrap location reveal" id="location">
  ${kicker("→", "LOCATION")}
  <h2 class="sub">${L("찾아오는 길", "How to find us")}</h2>
  <div class="map-card">
    <div class="map-frame"><iframe src="https://maps.google.com/maps?q=${q}&amp;hl=ko&amp;z=16&amp;output=embed" title="${esc(loc.name.ko)} 지도" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe></div>
    <div class="map-info">
      <span class="map-pin" aria-hidden="true"></span>
      <p><strong>${t(loc.name)}${loc.room.ko ? " " + t(loc.room) : ""}</strong><span>${t(loc.address)}</span></p>
      <div class="map-buttons">
        <a href="https://map.naver.com/p/search/${q}" target="_blank" rel="noopener">${L("네이버 지도", "Naver Map")} ↗</a>
        <a href="https://map.kakao.com/?q=${q}" target="_blank" rel="noopener">${L("카카오맵", "Kakao Map")} ↗</a>
        <a href="https://www.google.com/maps/search/?api=1&amp;query=${q}" target="_blank" rel="noopener">${L("Google 지도", "Google Maps")} ↗</a>
      </div>
    </div>
  </div>
</section>`;

const contactRow = (label, html) => `<div class="contact-row"><span>${t(label)}</span><div>${html}</div></div>`;
pages["contact.html"] = layout({
  file: "contact.html",
  title: "Contact",
  body: `${pageHero("CONTACT / ATEL", { ko: "문의", en: "Contact" })}
<section class="section-wrap contact reveal">
  <div class="contact-card">
    ${contactRow({ ko: "교수 이메일", en: "Professor e-mail" }, `<a class="chip-link big" href="mailto:${esc(site.email)}">${esc(site.email)}</a>`)}
    ${contactRow({ ko: "학과 사이트", en: "Department website" }, `<a class="chip-link big" href="${esc(site.department)}" target="_blank" rel="noopener">${L("학과 사이트", "Department website")} ↗</a>`)}
  </div>
</section>
${locationBlock}`
});

// Gallery: year accordions; photos open in a lightbox, entries without a photo show a caption tile
const galleryTile = (g) => g.photo
  ? `<figure class="shot"><a href="${esc(g.photo)}" data-gallery="gallery" data-caption="${esc(dot(g.date) + " · " + g.title)}" data-caption-ko="${dot(g.date)} · ${koText(g.title)}"><img src="${esc(g.photo)}" alt="${esc(g.title)}" loading="lazy"></a><figcaption><b>${dot(g.date)}</b>${tr(g.title)}</figcaption></figure>`
  : `<figure class="shot shot-empty"><div class="ph" aria-hidden="true"></div><figcaption><b>${dot(g.date)}</b>${tr(g.title)}</figcaption></figure>`;
const galleryGroups = groupBy([...gallery].sort((a, b) => b.date.localeCompare(a.date)), yearOf).map((g) => ({ ...g, grid: true }));
pages["gallery.html"] = layout({
  file: "gallery.html",
  title: "Gallery",
  body: `${pageHero("GALLERY / ATEL", { ko: "갤러리", en: "Gallery" })}
<section class="section-wrap">${accordion(galleryGroups, (g) => galleryTile(g), { openCount: 2, unit: { ko: "건", en: "entries" }, grid: true })}</section>`
});

const val = (v) => t(v || "");
const equipCard = (e) => `<button type="button" class="equip" data-equip="${e.id}" aria-haspopup="dialog">
  <span class="equip-photo"><img src="${esc(e.photo)}" alt="" loading="lazy"></span>
  <span class="equip-body"><span class="equip-type">${t(e.type)}</span><b>${esc(e.name)}</b><span class="equip-more">${(e.specs || []).length ? L("특징·사양 보기", "Features & specs") : L("사진 크게 보기", "View photo")} →</span></span>
</button>`;
const BASIS = { lab: { ko: "연구실 기존 홈페이지", en: "Lab's previous website" }, maker: { ko: "제조사 자료", en: "Manufacturer document" }, reseller: { ko: "판매처 자료", en: "Distributor listing" } };
const equipSource = (e) => (e.source && BASIS[e.basis] ? `<p class="equip-source">${L("출처", "Source")}: <a href="${esc(e.source)}" target="_blank" rel="noopener">${t(BASIS[e.basis])} ↗</a></p>` : "");
const equipDialog = (e) => `<dialog class="equip-dialog" id="equip-${e.id}" aria-label="${esc(e.name)}">
  <button type="button" class="equip-close" aria-label="Close">×</button>
  <div class="equip-detail${(e.specs || []).length ? "" : " is-photo"}">
    <figure><img src="${esc(e.photo)}" alt="${esc(e.name)}" loading="lazy"></figure>
    <div class="equip-text">
      <p class="equip-type">${t(e.type)}</p>
      <h2>${esc(e.name)}</h2>
      ${(e.features || []).length ? `<h3>${L("특징", "Features")}</h3><ul>${e.features.map((x) => `<li>${t(x)}</li>`).join("")}</ul>` : ""}
      ${(e.specs || []).length ? `<h3>${L("사양", "Specifications")}</h3><dl>${e.specs.map((r) => `<div><dt>${t(r.label)}</dt><dd>${val(r.value)}</dd></div>`).join("")}</dl>` : `<p class="note">${L("상세 사양은 준비 중입니다.", "Detailed specifications are coming soon.")}</p>`}
      ${equipSource(e)}
    </div>
  </div>
</dialog>`;
pages["facility.html"] = layout({
  file: "facility.html",
  title: "Facility",
  body: `${pageHero("FACILITY / ATEL", { ko: "연구 시설", en: "Facilities" })}
<nav class="section-wrap equip-tabs" aria-label="Equipment categories">${facility.map((g) => `<a href="#${g.key}">${t(g.title)}<i>${g.items.length}</i></a>`).join("")}</nav>
${facility.map((g, i) => `<section class="section-wrap equip-group" id="${g.key}">
  ${kicker(String(i + 1).padStart(2, "0"), g.key.toUpperCase())}
  <h2 class="sub">${t(g.title)}</h2>
  <div class="equip-grid">${g.items.map(equipCard).join("")}</div>
</section>`).join("")}
${facility.flatMap((g) => g.items).map(equipDialog).join("")}`
});

// ---------- write ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, "public"), DIST, { recursive: true });
for (const [name, html] of Object.entries(pages)) fs.writeFileSync(path.join(DIST, name), html);
console.log(`Built ${Object.keys(pages).length} pages -> dist/`);

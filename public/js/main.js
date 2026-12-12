// Vanilla JS: menu, splash, language switch, year accordions, hero glow, scroll progress, reveal, count-up.
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- Mobile menu ----
(() => {
  const btn = document.querySelector(".menu-toggle");
  const nav = document.querySelector(".site-nav");
  if (!btn || !nav) return;
  const close = () => { btn.setAttribute("aria-expanded", "false"); nav.classList.remove("is-open"); };
  btn.addEventListener("click", () => {
    const open = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  });
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
})();

// ---- Splash: once per session; scroll / swipe / tap / key enters ----
(() => {
  const splash = document.getElementById("splash");
  if (!splash) return;
  if (root.classList.contains("splash-seen")) return splash.remove();
  const shownAt = performance.now();
  let entered = false, touchY = null;
  const handlers = [
    ["wheel", (e) => { if (Math.abs(e.deltaY) > 2) enter(); }],
    ["touchstart", (e) => { touchY = e.touches[0]?.clientY ?? null; }],
    ["touchmove", (e) => { if (touchY !== null && Math.abs(e.touches[0].clientY - touchY) > 12) enter(); }],
    ["keydown", (e) => { if (["ArrowDown", "PageDown", " ", "Enter", "Escape"].includes(e.key)) { e.preventDefault(); enter(); } }]
  ];
  function enter() {
    if (entered || performance.now() - shownAt < 450) return;
    entered = true;
    try { sessionStorage.setItem("atel-splash-seen", "1"); } catch {}
    window.scrollTo(0, 0);
    splash.classList.add("is-leaving");
    root.classList.remove("splash-lock");
    handlers.forEach(([t, h]) => window.removeEventListener(t, h));
    setTimeout(() => splash.remove(), 800);
  }
  handlers.forEach(([t, h]) => window.addEventListener(t, h, { passive: t !== "keydown" }));
  splash.addEventListener("click", enter);
})();

// ---- KOR / ENG switch (CSS shows [data-l=ko] or [data-l=en]) ----
(() => {
  const header = document.querySelector(".site-header");
  if (!header) return;
  const sw = document.createElement("div");
  sw.className = "lang-switch";
  sw.setAttribute("role", "group");
  sw.setAttribute("aria-label", "Language");
  sw.innerHTML = '<button type="button" data-lang="ko">KOR</button><button type="button" data-lang="en">ENG</button>';
  header.insertBefore(sw, header.querySelector(".menu-toggle"));
  const apply = (lang) => {
    root.classList.toggle("lang-en", lang === "en");
    root.lang = lang;
    sw.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    try { localStorage.setItem("atel-lang", lang); } catch {}
  };
  let cur = "ko";
  try { cur = localStorage.getItem("atel-lang") === "en" ? "en" : "ko"; } catch {}
  sw.addEventListener("click", (e) => { const b = e.target.closest("button[data-lang]"); if (b) apply(b.dataset.lang); });
  apply(cur);
})();

// ---- Year accordions: click to expand / collapse, plus expand-all / collapse-all ----
(() => {
  const accs = document.querySelectorAll(".acc");
  if (!accs.length) return;
  const set = (acc, open) => {
    acc.classList.toggle("is-open", open);
    acc.querySelector(".acc-head").setAttribute("aria-expanded", String(open));
    if (open) acc.querySelectorAll(".item").forEach((it, i) => it.style.setProperty("--n", Math.min(i, 10)));
  };
  accs.forEach((acc) => {
    acc.querySelectorAll(".item").forEach((it, i) => it.style.setProperty("--n", Math.min(i, 10)));
    acc.querySelector(".acc-head").addEventListener("click", () => set(acc, !acc.classList.contains("is-open")));
  });
  document.querySelectorAll("[data-acc]").forEach((b) => b.addEventListener("click", () => {
    const open = b.dataset.acc === "open";
    b.closest(".acc-wrap").querySelectorAll(".acc").forEach((a) => set(a, open));
  }));
})();

// ---- Hero: glow follows the pointer ----
(() => {
  const hero = document.getElementById("hero");
  if (!hero || reduce) return;
  hero.addEventListener("pointermove", (e) => {
    const r = hero.getBoundingClientRect();
    hero.style.setProperty("--mx", `${e.clientX - r.left}px`);
    hero.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
})();

// ---- Scroll progress bar ----
(() => {
  const bar = document.querySelector(".progress");
  if (!bar) return;
  let ticking = false;
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
    ticking = false;
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
})();

// ---- Count-up + reveal on scroll ----
(() => {
  const nums = document.querySelectorAll(".stat-num[data-count]");
  const reveals = document.querySelectorAll(".reveal");
  const run = (el) => {
    const target = Number(el.dataset.count) || 0;
    if (reduce) return (el.textContent = target);
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / 1100);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  if (!("IntersectionObserver" in window)) {
    nums.forEach(run);
    reveals.forEach((e) => e.classList.add("in"));
    return;
  }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.querySelectorAll(".stat-num[data-count]").forEach(run);
    io.unobserve(e.target);
  }), { threshold: 0.15 });
  reveals.forEach((n) => io.observe(n));
  // stat numbers that are not inside a .reveal block
  const standalone = [...nums].filter((n) => !n.closest(".reveal"));
  if (standalone.length) {
    const io2 = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { run(e.target); io2.unobserve(e.target); } }), { threshold: 0.4 });
    standalone.forEach((n) => io2.observe(n));
  }
})();

// ---- Lightbox for [data-gallery] photos (news thumbnails, gallery, facility) ----
(() => {
  const links = [...document.querySelectorAll("[data-gallery]")];
  if (!links.length) return;
  const box = document.createElement("div");
  box.className = "lightbox";
  box.hidden = true;
  box.innerHTML = '<button class="lb-close" type="button" aria-label="Close">×</button><button class="lb-prev" type="button" aria-label="Previous">‹</button><figure><img alt=""><figcaption></figcaption></figure><button class="lb-next" type="button" aria-label="Next">›</button>';
  document.body.append(box);
  const im = box.querySelector("img"), cap = box.querySelector("figcaption");
  let set = [], i = 0;
  const show = () => {
    const a = set[i];
    im.src = a.getAttribute("href");
    im.style.animation = "none"; void im.offsetWidth; im.style.animation = "";
    cap.textContent = ((!root.classList.contains("lang-en") && a.dataset.captionKo) || a.dataset.caption || "") + (set.length > 1 ? `  (${i + 1} / ${set.length})` : "");
    box.querySelector(".lb-prev").hidden = box.querySelector(".lb-next").hidden = set.length < 2;
  };
  const close = () => { box.hidden = true; im.removeAttribute("src"); root.classList.remove("lightbox-open"); };
  const step = (d) => { i = (i + d + set.length) % set.length; show(); };
  links.forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    set = links.filter((x) => x.dataset.gallery === a.dataset.gallery);
    i = Math.max(0, set.indexOf(a));
    box.hidden = false;
    root.classList.add("lightbox-open");
    show();
  }));
  box.querySelector(".lb-close").onclick = close;
  box.querySelector(".lb-prev").onclick = () => step(-1);
  box.querySelector(".lb-next").onclick = () => step(1);
  box.addEventListener("click", (e) => { if (e.target === box) close(); });
  document.addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  });
})();

// ---- Equipment detail dialogs (facility page) ----
(() => {
  document.querySelectorAll("[data-equip]").forEach((btn) => {
    const dlg = document.getElementById("equip-" + btn.dataset.equip);
    btn.addEventListener("click", () => { dlg.showModal(); dlg.scrollTop = 0; root.classList.add("lightbox-open"); });
  });
  document.querySelectorAll(".equip-dialog").forEach((dlg) => {
    dlg.querySelector(".equip-close").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => root.classList.remove("lightbox-open"));
  });
})();

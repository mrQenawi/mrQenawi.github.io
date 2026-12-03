(() => {
  "use strict";

  // TODO: the address the contact form opens in the visitor's mail app
  const CONTACT_EMAIL = "amr.qenawi@live.com";

  const DATA = window.PORTFOLIO || [];
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach(c => c != null && el.append(c));
    return el;
  };

  const nav = $("#nav"), frame = $("#frame"), caption = $("#caption"), count = $("#count"), blurb = $("#blurb");
  const prevBtn = $("#prev"), nextBtn = $("#next"), playBtn = $("#play");

  const state = { sec: null, gi: 0, i: 0, win: null, book: null };

  /* ------------------------------------------------------------ modes */
  function setMode(mode) {
    document.body.dataset.mode = mode;
    document.querySelectorAll(".pane").forEach(p => p.classList.toggle("is-active", p.dataset.pane === mode));
    $(".nav-item.is-contact").classList.toggle("contact-on", mode === "contact");
    if (mode !== "view") stopMedia();
  }

  function goHome() {
    closeWindow();
    document.querySelectorAll(".subs").forEach(s => (s.hidden = true));
    document.querySelectorAll("[aria-expanded]").forEach(b => b.setAttribute("aria-expanded", "false"));
    setMode("home");
    history.replaceState(null, "", location.pathname);
  }

  /* ------------------------------------------------------------ nav */
  function buildNav() {
    DATA.forEach(sec => {
      const item = h("div", { class: "nav-item", "data-sec": sec.id });
      const btn = h("button", { class: "nav-btn", "aria-expanded": "false" }, sec.label);
      item.append(btn);
      if (sec.groups.length > 1) {
        const subs = h("div", { class: "subs", hidden: true });
        sec.groups.forEach((g, gi) => {
          const sb = h("button", { class: "sub-btn", "aria-expanded": "false",
            onclick: () => toggleWindow(sec, gi, sb) }, g.label);
          subs.append(sb);
        });
        item.append(subs);
        btn.addEventListener("click", () => {
          const open = subs.hidden;
          document.querySelectorAll(".subs").forEach(s => { if (s !== subs) s.hidden = true; });
          document.querySelectorAll(".nav-btn").forEach(b => b.setAttribute("aria-expanded", "false"));
          subs.hidden = !open;
          btn.setAttribute("aria-expanded", String(open));
          if (open) toggleWindow(sec, 0, subs.querySelector(".sub-btn"));
          else goHome();
        });
      } else {
        btn.addEventListener("click", () => toggleWindow(sec, 0, btn));
      }
      nav.append(item);
    });

    const contact = h("div", { class: "nav-item is-contact" },
      h("button", { class: "nav-btn", onclick: () => {
        closeWindow();
        document.querySelectorAll(".subs").forEach(s => (s.hidden = true));
        setMode("contact");
        history.replaceState(null, "", "#contact");
      } }, "Contact"));
    nav.append(contact);
  }

  function closeWindow() {
    if (state.win) state.win.remove();
    state.win = null;
    document.querySelectorAll(".sub-btn, .nav-item > .nav-btn").forEach(b => {
      if (!b.parentElement.querySelector(".subs:not([hidden])")) b.setAttribute("aria-expanded", "false");
    });
    document.querySelectorAll(".sub-btn").forEach(b => b.setAttribute("aria-expanded", "false"));
  }

  function toggleWindow(sec, gi, anchor, startAt = 0) {
    if (state.win && state.sec === sec && state.gi === gi) { goHome(); return; }
    closeWindow();
    // collapse other sections' sub-lists
    document.querySelectorAll(".nav-item").forEach(it => {
      if (it.dataset.sec !== sec.id) {
        const s = it.querySelector(".subs"); if (s) s.hidden = true;
        it.querySelector(".nav-btn").setAttribute("aria-expanded", "false");
      }
    });
    const g = sec.groups[gi];
    state.sec = sec; state.gi = gi;
    anchor.setAttribute("aria-expanded", "true");
    anchor.style.display = "none"; // the window title bar takes the label's place

    const label = sec.groups.length === 1 ? sec.label.replace("\n", " ") : g.label;
    const body = h("div", { class: "win-body" });
    const win = h("div", { class: "win", role: "region", "aria-label": label, "data-cols": g.items.some(x => x.type === "youtube") ? "3" : "4" },
      h("div", { class: "win-bar" }, h("span", {}, label),
        h("button", { class: "win-x", "aria-label": "Close", onclick: () => { anchor.style.display = ""; goHome(); } })),
      g.note ? h("p", { class: "win-note" }, g.note) : null,
      g.list ? h("ul", { class: "win-list" }, g.list.map(t => h("li", {}, t))) : null,
      g.items.length ? body : null);
    win._restore = () => { anchor.style.display = ""; };

    g.items.forEach((it, i) => {
      const cls = ["thumb", it.type === "video" && "vid", it.type === "youtube" && "yt",
        it.type === "tool" && "tool", sec.id === "logos" && "logo"].filter(Boolean).join(" ");
      const content = it.type === "tool" ? it.title
        : h("img", { src: it.thumb, alt: it.title, loading: "lazy", decoding: "async" });
      const style = it.type === "youtube" ? "aspect-ratio:16/9" : (it.type === "book" ? `aspect-ratio:${it.w}/${it.h}` : null);
      body.append(h("button", { class: cls, title: it.title, style, onclick: () => { show(i); if (innerWidth <= 820) $("#stage").scrollIntoView({ behavior: "smooth" }); } }, content));
    });

    anchor.after(win);
    state.win = win;
    if (g.items.length) show(startAt);
    else { stopMedia(); frame.replaceChildren(); caption.textContent = ""; count.textContent = ""; setMode("view"); updateArrows(); }
  }

  // closing a window should bring back a hidden single-group label
  const _close = closeWindow;
  closeWindow = function () {
    if (state.win && state.win._restore) state.win._restore();
    _close();
  };

  /* ------------------------------------------------------------ viewer */
  function items() { return state.sec ? state.sec.groups[state.gi].items : []; }

  function stopMedia() {
    frame.querySelectorAll("video").forEach(v => v.pause());
    frame.querySelectorAll("iframe").forEach(f => f.remove());
    playBtn.classList.remove("is-playing");
  }

  function show(i) {
    const list = items();
    if (!list.length) return;
    state.i = (i + list.length) % list.length;
    const it = list[state.i];
    stopMedia();
    state.book = null;
    setMode("view");
    frame.replaceChildren();
    playBtn.hidden = true;
    caption.textContent = it.title || "";
    blurb.textContent = it.text || "";
    blurb.hidden = !it.text;

    if (it.type === "image") {
      frame.append(h("img", { src: it.src, alt: it.title, class: state.sec.id === "logos" ? "logo-img" : null }));
    } else if (it.type === "video") {
      const v = h("video", { src: it.src, poster: it.thumb, playsinline: true, loop: true, preload: "metadata" });
      v.addEventListener("click", togglePlay);
      v.addEventListener("play", () => playBtn.classList.add("is-playing"));
      v.addEventListener("pause", () => playBtn.classList.remove("is-playing"));
      frame.append(v);
      playBtn.hidden = false;
    } else if (it.type === "youtube") {
      frame.append(h("iframe", {
        src: `https://www.youtube-nocookie.com/embed/${it.id}?rel=0&modestbranding=1&playsinline=1`,
        title: it.title, allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowfullscreen: true }));
    } else if (it.type === "book") {
      state.book = makeBook(it);
      frame.append(state.book.el);
    } else if (it.type === "tool") {
      frame.append(h("iframe", { class: "tool", src: it.src, title: it.title, allow: "camera; microphone; fullscreen; clipboard-write" }));
      caption.replaceChildren(it.title + " — ", h("a", { href: it.src, target: "_blank", rel: "noopener" }, "open full screen ↗"));
    }

    if (state.win) state.win.querySelectorAll(".thumb").forEach((t, n) => {
      t.classList.toggle("is-on", n === state.i);
      if (n === state.i) {
        // scroll only the thumbnail grid, never the page (on phones the page
        // would jump up to the thumbnails)
        const box = t.parentElement, top = t.offsetTop - box.offsetTop;
        if (top < box.scrollTop) box.scrollTo({ top, behavior: "smooth" });
        else if (top + t.offsetHeight > box.scrollTop + box.clientHeight)
          box.scrollTo({ top: top + t.offsetHeight - box.clientHeight, behavior: "smooth" });
      }
    });
    updateArrows();
    history.replaceState(null, "", `#${state.sec.id}/${state.gi}/${state.i}`);
  }

  function updateArrows() {
    const list = items();
    if (state.book) {
      prevBtn.disabled = state.book.cur === 0;
      nextBtn.disabled = state.book.cur === state.book.n - 1;
      count.textContent = `${String(state.book.cur + 1).padStart(2, "0")} / ${String(state.book.n).padStart(2, "0")}`;
    } else {
      prevBtn.disabled = nextBtn.disabled = list.length < 2;
      count.textContent = list.length > 1 ? `${state.i + 1} / ${list.length}` : "";
    }
  }

  function togglePlay() {
    const v = $("video", frame);
    if (!v) return;
    v.paused ? v.play() : v.pause();
  }

  prevBtn.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));
  playBtn.addEventListener("click", togglePlay);
  function step(d) {
    if (state.book) state.book.go(state.book.cur + d);
    else show(state.i + d);
  }
  document.addEventListener("keydown", e => {
    if (document.body.dataset.mode !== "view" || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === " " && $("video", frame)) { e.preventDefault(); togglePlay(); }
    else if (e.key === "Escape") goHome();
  });

  /* ------------------------------------------------------------ flipbook */
  function makeBook(it) {
    const el = h("div", { class: "book", role: "img", "aria-label": it.title });
    const pageEl = n => h("div", { class: "page" }, h("img", { src: it.pages[n], alt: `${it.title} — page ${n + 1}`, draggable: "false" }));
    const preload = n => { if (it.pages[n]) new Image().src = it.pages[n]; };

    const book = { el, n: it.pages.length, cur: 0, busy: false, top: pageEl(0) };
    el.prepend(book.top);
    preload(1);

    book.go = n => {
      if (book.busy || n < 0 || n >= book.n || n === book.cur) return;
      book.busy = true;
      const fwd = n > book.cur;
      const nextEl = pageEl(n);
      if (fwd) {
        // the new page waits underneath; the current one lifts up and over the top
        nextEl.classList.add("shade");
        el.prepend(nextEl);
        book.top.classList.add("flip-out");
        book.top.addEventListener("animationend", () => { book.top.remove(); done(); }, { once: true });
      } else {
        nextEl.classList.add("flip-in");
        el.append(nextEl);
        nextEl.addEventListener("animationend", () => { book.top.remove(); nextEl.classList.remove("flip-in"); done(); }, { once: true });
      }
      function done() {
        nextEl.classList.remove("shade");
        book.top = nextEl; book.cur = n; book.busy = false;
        preload(n + 1); preload(n - 1);
        updateArrows();
      }
    };

    // swipe / drag
    let sx = 0, sy = 0;
    el.addEventListener("pointerdown", e => { sx = e.clientX; sy = e.clientY; });
    el.addEventListener("pointerup", e => {
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return;
      const d = Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 1 : -1) : (dx < 0 ? 1 : -1);
      book.go(book.cur + d);
    });

    fitBook(el, it.w / it.h);
    return book;
  }

  function fitBook(el, ratio) {
    const fit = () => {
      if (!el.isConnected) return;
      const W = frame.clientWidth, H = frame.clientHeight;
      let w = W, hgt = W / ratio;
      if (hgt > H) { hgt = H; w = H * ratio; }
      el.style.width = w + "px"; el.style.height = hgt + "px";
    };
    requestAnimationFrame(fit);
    window.addEventListener("resize", fit);
  }

  /* ------------------------------------------------------------ contact */
  $(".ghost").textContent = Array(60).fill(
    "graphic design art direction motion graphics video editing ui ux design event posters calendars branding logos"
  ).join(" ");
  $("#contact").addEventListener("submit", e => {
    e.preventDefault();
    const s = $("#subject").value.trim(), m = $("#message").value.trim();
    if (!CONTACT_EMAIL) { alert("Contact email isn't set yet (CONTACT_EMAIL in js/main.js)."); return; }
    location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(s)}&body=${encodeURIComponent(m)}`;
  });

  /* ------------------------------------------------------------ noise */
  (function noise() {
    const c = $("#noise"), ctx = c.getContext("2d");
    const tiles = Array.from({ length: 6 }, () => {
      const t = document.createElement("canvas"); t.width = t.height = 160;
      const tx = t.getContext("2d"), img = tx.createImageData(160, 160), d = img.data;
      for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      tx.putImageData(img, 0, 0);
      return ctx.createPattern(t, "repeat");
    });
    const size = () => { c.width = innerWidth; c.height = innerHeight; };
    size(); addEventListener("resize", size);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let f = 0, last = 0;
    (function tick(t) {
      if (t - last > 70) {
        last = t;
        ctx.save();
        ctx.translate(Math.random() * -160, Math.random() * -160);
        ctx.fillStyle = tiles[f++ % tiles.length];
        ctx.fillRect(0, 0, c.width + 160, c.height + 160);
        ctx.restore();
      }
      if (!still) requestAnimationFrame(tick);
    })(0);
  })();

  /* ------------------------------------------------------------ boot */
  buildNav();
  $("[data-home]").addEventListener("click", e => { e.preventDefault(); goHome(); });
  document.body.dataset.mode = "home";

  function route() {
  const [sid, gi, i] = location.hash.slice(1).split("/");
  if (!sid) { goHome(); return; }
  else if (sid === "contact") $(".is-contact .nav-btn").click();
  else {
    const sec = DATA.find(s => s.id === sid);
    if (sec) {
      const item = nav.querySelector(`[data-sec="${sid}"]`);
      const g = Math.min(+gi || 0, sec.groups.length - 1);
      if (sec.groups.length > 1) {
        item.querySelector(".subs").hidden = false;
        item.querySelector(".nav-btn").setAttribute("aria-expanded", "true");
        toggleWindow(sec, g, item.querySelectorAll(".sub-btn")[g], +i || 0);
      } else toggleWindow(sec, 0, item.querySelector(".nav-btn"), +i || 0);
    }
  }
  }
  // toggleWindow() closes a window that is already open, so start clean on every route
  addEventListener("hashchange", () => { const h = location.hash; goHome(); history.replaceState(null, "", h); route(); });
  route();
})();

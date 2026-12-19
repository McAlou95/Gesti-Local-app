"use strict";

// Page d'accueil : menus déroulants, onglets, animations, compteurs, démonstration de la caisse.

(function () {
  const $ = id => document.getElementById(id);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fmt = n => Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ");

  const top = $("top");
  const nav = $("nav");
  const burger = $("burger");

  $("year").textContent = new Date().getFullYear();

  // Une personne déjà connectée voit « Mon espace » à la place de « Se connecter »
  try {
    if (localStorage.getItem("gl-session")) {
      document.querySelectorAll(".js-login").forEach(link => { link.textContent = "Mon espace"; });
    }
  } catch (error) {
    // stockage indisponible : le lien reste « Se connecter »
  }

  // ---------- En-tête ----------
  const onScroll = () => top.classList.toggle("scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // ---------- Menus ----------
  const items = Array.from(document.querySelectorAll(".nav-item.has-menu"));

  function closeMenus() {
    items.forEach(item => {
      item.classList.remove("open");
      item.querySelector(".nav-link").setAttribute("aria-expanded", "false");
    });
  }

  function setDrawer(open) {
    nav.classList.toggle("open", open);
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
    document.body.style.overflow = open ? "hidden" : "";
    if (!open) closeMenus();
  }

  items.forEach(item => {
    const button = item.querySelector(".nav-link");

    button.addEventListener("click", () => {
      const willOpen = !item.classList.contains("open");
      closeMenus();
      if (willOpen) {
        item.classList.add("open");
        button.setAttribute("aria-expanded", "true");
      }
    });
  });

  burger.addEventListener("click", () => setDrawer(!nav.classList.contains("open")));
  document.addEventListener("click", event => {
    if (!event.target.closest(".nav-item.has-menu")) closeMenus();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") { closeMenus(); setDrawer(false); }
  });
  window.matchMedia("(min-width: 1181px)").addEventListener("change", () => setDrawer(false));

  // ---------- Onglets des fonctions ----------
  const tabs = Array.from(document.querySelectorAll(".tab-list [data-tab]"));
  const panels = Array.from(document.querySelectorAll(".panel"));

  function activate(id) {
    if (!panels.some(panel => panel.id === id)) return false;

    tabs.forEach(tab => tab.setAttribute("aria-selected", String(tab.dataset.tab === id)));
    panels.forEach(panel => { panel.hidden = panel.id !== id; });

    // Relance l'animation des barres du panneau affiché
    const shown = document.getElementById(id);
    shown.querySelectorAll("[data-bars]").forEach(node => {
      node.classList.remove("bars-on");
      requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add("bars-on")));
    });
    return true;
  }

  // Lecture automatique des onglets, avec une barre de progression ; elle s'arrête dès que la personne agit
  const order = tabs.map(tab => tab.dataset.tab);
  let auto = !reduceMotion;
  let tabsVisible = false;
  let autoTimer = null;

  const activeTab = () => tabs.find(tab => tab.getAttribute("aria-selected") === "true") || tabs[0];
  const clearTimed = () => tabs.forEach(tab => tab.classList.remove("timed"));

  function schedule() {
    clearTimeout(autoTimer);
    clearTimed();
    if (!auto || !tabsVisible) return;

    const current = activeTab();
    void current.offsetWidth;
    current.classList.add("timed");

    autoTimer = setTimeout(() => {
      activate(order[(order.indexOf(current.dataset.tab) + 1) % order.length]);
      schedule();
    }, 7000);
  }

  function stopAuto() {
    auto = false;
    clearTimeout(autoTimer);
    clearTimed();
  }

  tabs.forEach(tab => tab.addEventListener("click", () => { stopAuto(); activate(tab.dataset.tab); }));
  panels.forEach(panel => {
    panel.addEventListener("pointerenter", stopAuto);
    panel.addEventListener("focusin", stopAuto);
  });

  const tabsBox = document.querySelector(".tabs");
  if (tabsBox && auto && "IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      tabsVisible = entries[0].isIntersecting;
      schedule();
    }, { threshold: 0.4 }).observe(tabsBox);
  }

  // Les liens « #f-… » (menus, cartes, pied de page) ouvrent le bon onglet
  document.querySelectorAll('a[href^="#f-"]').forEach(link => {
    link.addEventListener("click", event => {
      const id = link.getAttribute("href").slice(1);
      stopAuto();
      if (!activate(id)) return;

      event.preventDefault();
      closeMenus();
      setDrawer(false);
      history.replaceState(null, "", "#" + id);
      document.getElementById("fonctions").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    });
  });

  if (location.hash.startsWith("#f-") && activate(location.hash.slice(1))) {
    stopAuto();
    setTimeout(() => document.getElementById("fonctions").scrollIntoView(), 60);
  }

  // Les autres liens des menus referment le menu
  nav.querySelectorAll("a").forEach(link => link.addEventListener("click", () => { closeMenus(); setDrawer(false); }));

  // ---------- Apparition, barres et compteurs ----------
  function countUp(node) {
    const target = Number(node.dataset.count);
    const suffix = node.dataset.suffix || "";

    if (reduceMotion || !Number.isFinite(target)) { node.textContent = fmt(target) + suffix; return; }

    const start = performance.now();
    const duration = 1500;

    (function step(now) {
      const t = Math.min(1, (now - start) / duration);
      node.textContent = fmt(target * (1 - Math.pow(1 - t, 3))) + suffix;
      if (t < 1) requestAnimationFrame(step);
    })(start);
  }

  const watcher = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;

      const node = entry.target;
      node.classList.add("in");
      if (node.matches("[data-count]")) countUp(node);
      node.querySelectorAll("[data-count]").forEach(countUp);
      watcher.unobserve(node);
    });
  }, { threshold: 0.18, rootMargin: "0px 0px -5% 0px" }) : null;

  const targets = document.querySelectorAll(".reveal, [data-bars], .stat b");

  if (watcher) {
    targets.forEach(node => watcher.observe(node));
  } else {
    targets.forEach(node => node.classList.add("in"));
  }

  document.querySelectorAll(".card, .start, .price, .soon").forEach(box => {
    box.classList.add("spot");
    box.addEventListener("pointermove", event => {
      const rect = box.getBoundingClientRect();
      box.style.setProperty("--mx", (event.clientX - rect.left) + "px");
      box.style.setProperty("--my", (event.clientY - rect.top) + "px");
    });
  });

  // ---------- Démonstration de la caisse (héros) ----------
  const pos = $("pos");

  if (pos) {
    const products = [["Sac de riz 50 kg", 22500], ["Huile 5 L", 5800], ["Sucre 25 kg", 16000]];
    const buttons = Array.from(pos.querySelectorAll(".pos-items button"));
    const pays = Array.from(pos.querySelectorAll(".pos-pay span"));
    const cart = $("posCart");
    const totalNode = $("posTotal");
    const toast = $("posToast");
    const go = $("posGo");
    const wave = $("floatWave");
    const WAVE_BASE = 1240000;

    let lines = [];
    let shown = 0;
    let visible = true;
    let waiters = [];

    const total = () => lines.reduce((sum, line) => sum + line.price * line.qty, 0);
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const whenVisible = () => visible ? Promise.resolve() : new Promise(resolve => waiters.push(resolve));

    function render() {
      cart.innerHTML = lines.map(line =>
        `<li><span>${line.name} × ${line.qty}</span><b>${fmt(line.price * line.qty)}</b></li>`
      ).join("");
    }

    function tween(node, from, to, suffix) {
      if (reduceMotion) { node.textContent = fmt(to) + suffix; return; }

      const start = performance.now();
      (function step(now) {
        const t = Math.min(1, (now - start) / 450);
        node.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - t, 3))) + suffix;
        if (t < 1) requestAnimationFrame(step);
      })(start);
    }

    function setTotal() {
      const next = total();
      tween(totalNode, shown, next, " FCFA");
      shown = next;
    }

    async function tap(index) {
      await whenVisible();
      buttons[index].classList.add("tap");

      const [name, price] = products[index];
      const line = lines.find(item => item.name === name);
      if (line) line.qty += 1; else lines.push({ name, price, qty: 1 });

      render();
      setTotal();
      await sleep(260);
      buttons[index].classList.remove("tap");
      await sleep(760);
    }

    function reset() {
      lines = [];
      shown = 0;
      render();
      totalNode.textContent = "0 FCFA";
      pays.forEach(pay => pay.classList.remove("on"));
      toast.classList.remove("show");
      wave.textContent = fmt(WAVE_BASE) + " FCFA";
    }

    function staticState() {
      lines = [{ name: products[0][0], price: products[0][1], qty: 2 }, { name: products[1][0], price: products[1][1], qty: 1 }];
      render();
      shown = total();
      totalNode.textContent = fmt(shown) + " FCFA";
      pays[1].classList.add("on");
      toast.classList.add("show");
      wave.textContent = fmt(WAVE_BASE + shown) + " FCFA";
    }

    async function loop() {
      for (;;) {
        reset();
        await sleep(900);
        await tap(0);
        await tap(1);
        await tap(0);

        await whenVisible();
        pays[1].classList.add("on");
        await sleep(800);

        await whenVisible();
        go.classList.add("press");
        await sleep(240);
        go.classList.remove("press");

        toast.classList.add("show");
        tween(wave, WAVE_BASE, WAVE_BASE + total(), " FCFA");
        await sleep(3200);

        toast.classList.remove("show");
        await sleep(700);
      }
    }

    if (reduceMotion) {
      staticState();
    } else {
      if ("IntersectionObserver" in window) {
        new IntersectionObserver(entries => {
          visible = entries[0].isIntersecting;
          if (visible) { waiters.forEach(resolve => resolve()); waiters = []; }
        }, { threshold: 0.1 }).observe(pos);
      }
      loop();
    }
  }

  // ---------- Barre « Créer mon compte » sur téléphone ----------
  const bar = $("bar");
  const hero = document.querySelector(".hero");

  if (bar && hero && "IntersectionObserver" in window) {
    new IntersectionObserver(entries => {
      bar.classList.toggle("show", !entries[0].isIntersecting);
    }, { threshold: 0 }).observe(hero);
  }

  // ---------- Aide WhatsApp : invisible dans le haut de page, visible ensuite ----------
  const chatBtn = $("chatBtn");
  const bubble = $("chatBubble");
  let bubbleTimer = null;
  let bubbleDismissed = false;

  try { bubbleDismissed = sessionStorage.getItem("gl-bubble") === "1"; } catch (error) { /* ignoré */ }

  function setChat(show) {
    if (!chatBtn) return;
    chatBtn.classList.toggle("show", show);

    clearTimeout(bubbleTimer);
    if (!show && bubble) bubble.classList.remove("show");
    if (show && bubble && !bubbleDismissed) bubbleTimer = setTimeout(() => bubble.classList.add("show"), 5000);
  }

  if (chatBtn && hero && "IntersectionObserver" in window) {
    new IntersectionObserver(entries => setChat(!entries[0].isIntersecting), { threshold: 0 }).observe(hero);
  } else {
    setChat(true);
  }

  if (bubble) {
    $("chatClose").addEventListener("click", () => {
      bubble.classList.remove("show");
      bubbleDismissed = true;
      try { sessionStorage.setItem("gl-bubble", "1"); } catch (error) { /* ignoré */ }
    });
  }
})();
"use strict";

const canManage = () => state.role === "owner" || state.role === "manager";

const PAYMENT_COLORS = {
  especes: "#1f9d63",
  wave: "#1dc8ff",
  orange_money: "#ff7900",
  credit: "#d49a06",
  banque: "#0747a6"
};

const KIND_LABEL = {
  cash: "Espèces",
  wave: "Wave",
  orange_money: "Orange Money",
  receivable: "Créances",
  bank: "Banque",
  other: "Autre"
};

const loadingHTML = '<p class="chart-empty">Chargement...</p>';

function ymd(date) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const parseDay = text => new Date(text + "T00:00:00");

function formatDay(text) {
  return parseDay(text).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatDateTime(text) {
  return new Date(text).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function presetRange(preset, fromId, toId) {
  const now = new Date();
  const today = ymd(now);

  if (preset === "today") return [today, today];
  if (preset === "week") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return [ymd(start), today];
  }
  if (preset === "month") return [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), today];
  if (preset === "lastmonth") {
    return [ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), ymd(new Date(now.getFullYear(), now.getMonth(), 0))];
  }
  if (preset === "year") return [ymd(new Date(now.getFullYear(), 0, 1)), today];

  const from = $(fromId).value || today;
  const to = $(toId).value || today;
  return from <= to ? [from, to] : [to, from];
}

const nameOf = (list, id, field) => {
  const record = list.find(item => item.id === id);
  return record ? getField(record, field) || "" : "";
};
const accountName = id => nameOf(state.accounts, id, FIELD.account.name);
const categoryName = id => nameOf(state.categories, id, FIELD.category.name);
const partyName = id => nameOf(state.tiers, id, FIELD.tier.name);

function whatsappLink(phone, text) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 9) digits = "221" + digits;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function accountLogo(kind) {
  if (kind === "cash") return LOGOS.espece;
  if (kind === "wave") return `<img src="${LOGO_FILES.wave}" alt="">`;
  if (kind === "orange_money") return `<img src="${LOGO_FILES.orange}" alt="">`;
  if (kind === "receivable") return LOGOS.credit;
  return '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#0747a6"/><path d="M8 16l12-7 12 7M11 17v10M18 17v10M22 17v10M29 17v10M8 30h24" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function openModal(html) {
  $("form-body").innerHTML = html;
  $("form-modal").classList.remove("hidden");
}

function closeModal() {
  $("form-modal").classList.add("hidden");
  $("form-body").innerHTML = "";
}

function fieldHTML(field) {
  const id = "f-" + field.name;
  const label = escapeHTML(field.label);
  const hint = field.hint ? `<small class="muted">${escapeHTML(field.hint)}</small>` : "";

  if (field.type === "checkbox") {
    return `<label class="check"><input type="checkbox" id="${id}" ${field.value ? "checked" : ""}> ${label}</label>`;
  }

  if (field.type === "select") {
    const options = field.options.map(([value, text]) =>
      `<option value="${escapeHTML(value)}" ${String(value) === String(field.value) ? "selected" : ""}>${escapeHTML(text)}</option>`
    ).join("");
    return `<div class="field"><label for="${id}">${label}</label><select id="${id}">${options}</select>${hint}</div>`;
  }

  const attrs = [
    `type="${field.type || "text"}"`,
    `value="${escapeHTML(field.value == null ? "" : field.value)}"`,
    field.step ? `step="${field.step}"` : "",
    field.min !== undefined ? `min="${field.min}"` : "",
    field.max !== undefined ? `max="${field.max}"` : "",
    field.inputmode ? `inputmode="${field.inputmode}"` : "",
    field.required ? "required" : ""
  ].join(" ");

  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" ${attrs}>${hint}</div>`;
}

function openForm({ title, intro, fields, submit = "Enregistrer", onSubmit }) {
  openModal(`
    <form id="generic-form">
      <h3>${escapeHTML(title)}</h3>
      ${intro ? `<p class="muted small">${escapeHTML(intro)}</p>` : ""}
      ${fields.map(fieldHTML).join("")}
      <p id="form-error" class="form-error hidden" role="alert"></p>
      <div class="modal-actions">
        <button type="button" class="btn btn-light" data-close>Annuler</button>
        <button type="submit" class="btn btn-primary">${escapeHTML(submit)}</button>
      </div>
    </form>
  `);

  const form = $("generic-form");
  form.querySelector("[data-close]").addEventListener("click", closeModal);

  form.addEventListener("submit", async event => {
    event.preventDefault();

    const values = {};
    fields.forEach(field => {
      const element = $("f-" + field.name);
      values[field.name] = field.type === "checkbox" ? element.checked : String(element.value).trim();
    });

    const button = form.querySelector("button[type=submit]");
    button.disabled = true;

    try {
      await onSubmit(values);
      closeModal();
    } catch (error) {
      const box = $("form-error");
      box.textContent = error.message;
      box.classList.remove("hidden");
      button.disabled = false;
    }
  });

  const first = form.querySelector("input:not([type=checkbox]), select");
  if (first) first.focus();
}

const PAGES = {
  dashboard: () => loadDashboard(),
  caisse: null,
  transactions: () => loadTransactions(),
  tresorerie: () => loadTreasury(),
  creances: () => loadCredits(),
  produits: () => loadProducts(),
  tiers: () => loadParties(),
  categories: () => loadCategoriesPage(),
  equipe: () => loadTeam()
};

function allowedPages() {
  if (state.role === "cashier") return ["caisse", "produits", "tiers"];
  if (state.role === "manager") return Object.keys(PAGES).filter(name => name !== "equipe");
  return Object.keys(PAGES);
}

function openSidebar() {
  $("sidebar").classList.add("open");
  $("scrim").classList.remove("hidden");
}

function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("scrim").classList.add("hidden");
}

function openSheet() {
  $("more-sheet").classList.remove("hidden");
  document.body.classList.add("sheet-open");
}

function closeSheet() {
  $("more-sheet").classList.add("hidden");
  document.body.classList.remove("sheet-open");
}

function updateTabs(name) {
  const tabs = Array.from(document.querySelectorAll(".tab[data-page]"));
  const current = tabs.find(tab => !tab.classList.contains("hidden") && tab.dataset.page === name);

  tabs.forEach(tab => tab.classList.toggle("active", tab === current));
  $("tab-more").classList.toggle("active", !current);
}

function showPage(name) {
  if (!allowedPages().includes(name)) name = "caisse";

  state.page = name;
  store.set("gl-page", name);

  document.querySelectorAll(".page").forEach(page => page.classList.toggle("hidden", page.id !== "page-" + name));
  document.querySelectorAll(".nav-item[data-page]").forEach(item => item.classList.toggle("active", item.dataset.page === name));
  document.body.classList.toggle("on-caisse", name === "caisse");
  updateTabs(name);
  closeSheet();

  closeSidebar();
  window.scrollTo(0, 0);

  if (PAGES[name]) PAGES[name]();
}

function startShell() {
  const allowed = allowedPages();

  document.querySelectorAll(".nav-item[data-page]").forEach(item => {
    item.classList.toggle("hidden", !allowed.includes(item.dataset.page));
  });

  const tabPages = state.role === "cashier" ? ["caisse", "produits", "tiers"] : ["caisse", "dashboard", "transactions", "tresorerie"];

  document.body.dataset.role = state.role;
  document.querySelectorAll(".tab[data-page]").forEach(tab => {
    tab.classList.toggle("hidden", !tabPages.includes(tab.dataset.page));
  });
  document.querySelectorAll(".sheet-grid [data-page]").forEach(item => {
    item.classList.toggle("hidden", !allowed.includes(item.dataset.page) || tabPages.includes(item.dataset.page));
  });

  $("more-shop").textContent = state.shop.name;
  $("more-user").textContent = `${displayLogin(state.user.email)} · ${ROLE_LABEL[state.role] || ""}`;
  $("nav-shop").textContent = state.shop.name;
  $("nav-user").textContent = `${displayLogin(state.user.email)} · ${ROLE_LABEL[state.role] || ""}`;

  const saved = store.get("gl-page");
  showPage(allowed.includes(saved) ? saved : (state.role === "cashier" ? "caisse" : "dashboard"));
  startLive();
}

const dash = { preset: "month", run: 0 };

function delta(current, previous, goodWhenUp = true) {
  if (!(previous > 0)) return current > 0 ? '<em class="delta">Nouveau</em>' : "";

  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return '<em class="delta">Stable</em>';

  const good = (pct > 0) === goodWhenUp;
  return `<em class="delta ${good ? "good" : "bad"}" title="Par rapport à la période précédente">${pct > 0 ? "+" : "-"}${Math.abs(pct)} %</em>`;
}

function statCard(kind, label, value, note, change) {
  return `
    <article class="stat stat-${kind}">
      ${change || ""}
      <span class="stat-label">${escapeHTML(label)}</span>
      <strong>${value}</strong>
      <small>${note ? escapeHTML(note) : "&nbsp;"}</small>
    </article>
  `;
}

const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

async function loadDashboard() {
  const run = ++dash.run;
  const [from, to] = presetRange(dash.preset, "dash-from", "dash-to");
  const days = Math.round((parseDay(to) - parseDay(from)) / 86400000) + 1;
  const unit = days > 62 ? "month" : "day";

  const prevTo = parseDay(from);
  prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo);
  prevFrom.setDate(prevFrom.getDate() - (days - 1));

  $("dash-period").textContent = from === to ? formatDay(from) : `du ${formatDay(from)} au ${formatDay(to)}`;
  document.querySelectorAll("#dash-presets .seg-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.preset === dash.preset);
  });
  $("dash-custom").classList.toggle("hidden", dash.preset !== "custom");

  $("dash-cards").innerHTML = loadingHTML;

  try {
    const shop = state.shop.id;
    const args = { p_shop: shop, p_from: from, p_to: to };

    const [overview, previous, series, byPayment, byCategory, top, balances, debts, alerts] = await Promise.all([
      Api.rpc("report_overview", args),
      Api.rpc("report_overview", { p_shop: shop, p_from: ymd(prevFrom), p_to: ymd(prevTo) }),
      Api.rpc("report_series", { ...args, p_unit: unit }),
      Api.rpc("report_by_payment", args),
      Api.rpc("report_by_category", args),
      Api.rpc("report_top_products", { ...args, p_limit: 8 }),
      Api.select("account_balances", { select: "*", shop_id: eq(shop), order: "name.asc" }),
      Api.select("party_balances", { select: "*", shop_id: eq(shop), balance: "gt.0", order: "balance.desc" }),
      Api.select("stock_alerts", { select: "*", shop_id: eq(shop), order: "name.asc" })
    ]);

    if (run !== dash.run) return;

    renderDashboard({ overview, previous, series, byPayment, byCategory, top, balances, debts, alerts, unit, from, to });
  } catch (error) {
    console.error(error);
    $("dash-cards").innerHTML = "";
    notify(error.message, true);
  }
}

function renderDashboard(data) {
  const { overview: o, previous: before, series, byPayment, byCategory, top, balances, debts, alerts, unit, from, to } = data;
  const recettes = Number(o.recettes);
  const depenses = Number(o.depenses);
  const marge = Number(o.marge);
  const ventes = Number(o.ventes);

  const cash = balances.filter(account => account.kind !== "receivable");
  const available = cash.reduce((sum, account) => sum + Number(account.balance), 0);
  const owed = debts.reduce((sum, debt) => sum + Number(debt.balance), 0);

  $("dash-cards").innerHTML = [
    statCard("rec", "Recettes", money(recettes), plural(ventes, "vente"), delta(recettes, Number(before.recettes))),
    statCard("dep", "Dépenses", money(depenses), plural(Number(o.nb_depenses), "dépense"), delta(depenses, Number(before.depenses), false)),
    statCard("sol", "Solde de la période", money(recettes - depenses), "Recettes moins dépenses"),
    statCard("mar", "Marge brute", money(marge), recettes > 0 ? `Taux de marge : ${Math.round((marge / recettes) * 1000) / 10} %` : "", delta(marge, Number(before.marge))),
    statCard("neu", "Panier moyen", money(ventes ? recettes / ventes : 0), "Recette moyenne par vente"),
    statCard("neu", "Argent disponible", money(available), "Espèces, Wave, Orange Money, banque"),
    statCard("cre", "Crédits à recevoir", money(owed), plural(debts.length, "client") + " débiteur" + (debts.length > 1 ? "s" : "")),
    statCard("neu", "Remboursements reçus", money(Number(o.creances_encaissees)), "Dettes encaissées sur la période")
  ].join("");

  const rows = series.map(point => {
    const date = parseDay(point.period);
    return {
      label: unit === "day"
        ? `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`
        : date.toLocaleDateString("fr-FR", { month: "short" }),
      title: unit === "day"
        ? date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" })
        : date.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }),
      recettes: Number(point.recettes),
      depenses: Number(point.depenses)
    };
  });
  Charts.bars($("chart-series"), rows);

  $("dash-accounts").innerHTML = cash.length ? `
    <ul class="mini-list">
      ${cash.map(account => `
        <li>
          <span class="mini-logo">${accountLogo(account.kind)}</span>
          <span class="grow">${escapeHTML(account.name)}</span>
          <b class="${Number(account.balance) < 0 ? "amt-dep" : ""}">${money(Number(account.balance))}</b>
        </li>`).join("")}
      <li class="mini-total"><span class="grow">Total disponible</span><b>${money(available)}</b></li>
    </ul>` : '<p class="chart-empty">Aucun compte.</p>';

  Charts.donut($("chart-payment"),
    byPayment.filter(item => item.flow === "recette").map(item => ({
      label: PAYMENT_LABEL[item.payment_method] || item.payment_method,
      value: Number(item.total),
      color: PAYMENT_COLORS[item.payment_method] || "#5f7168"
    })), "Recettes");

  Charts.hbars($("chart-categories"),
    byCategory.filter(item => item.flow === "depense").map(item => ({
      label: item.category,
      value: Number(item.total),
      note: plural(Number(item.operations), "opération")
    })), "#d9381e");

  $("top-products").innerHTML = top.length ? `
    <table class="mini-table">
      <thead><tr><th>Produit</th><th class="r">Qté</th><th class="r">Chiffre d'affaires</th><th class="r hide-sm">Marge</th></tr></thead>
      <tbody>${top.map(item => `
        <tr><td>${escapeHTML(item.label)}</td><td class="r">${Number(item.quantity)}</td>
        <td class="r"><b>${money(Number(item.revenue))}</b></td><td class="r hide-sm">${money(Number(item.margin))}</td></tr>`).join("")}
      </tbody>
    </table>` : '<p class="chart-empty">Aucune vente sur cette période.</p>';

  $("dash-credits").innerHTML = debts.length ? `
    <ul class="mini-list">
      ${debts.slice(0, 5).map(debt => `
        <li><span class="grow">${escapeHTML(debt.name)}</span><b class="amt-dep">${money(Number(debt.balance))}</b></li>`).join("")}
      ${debts.length > 5 ? `<li class="muted small">et ${debts.length - 5} autre(s)</li>` : ""}
      <li class="mini-total"><span class="grow">Total à recevoir</span><b>${money(owed)}</b></li>
    </ul>` : '<p class="chart-empty">Aucun crédit en cours.</p>';

  $("dash-stock").innerHTML = alerts.length ? `
    <ul class="mini-list">
      ${alerts.map(item => `
        <li><span class="grow">${escapeHTML(item.name)}</span><b class="amt-dep">${Number(item.stock_qty)} en stock</b></li>`).join("")}
    </ul>` : '<p class="chart-empty">Aucune alerte de stock.</p>';
}

const tx = { page: 1, size: 50, total: 0, rows: [], run: 0, ready: false };

function fillTransactionFilters() {
  if (tx.ready) return;
  tx.ready = true;

  $("tx-account").innerHTML = '<option value="">Tous les comptes</option>' +
    state.accounts.map(account => `<option value="${account.id}">${escapeHTML(getField(account, FIELD.account.name))}</option>`).join("");
}

function txParams() {
  const params = { select: "*", shop_id: eq(state.shop.id), order: "occurred_at.desc" };
  const preset = $("tx-preset").value;

  if (preset !== "all") {
    const [from, to] = presetRange(preset, "tx-from", "tx-to");
    const next = parseDay(to);
    next.setDate(next.getDate() + 1);
    params.and = `(occurred_at.gte.${from}T00:00:00Z,occurred_at.lt.${ymd(next)}T00:00:00Z)`;
  }

  const flow = $("tx-flow").value;
  if (flow) params.flow = eq(flow);

  const payment = $("tx-payment").value;
  if (payment) params.payment_method = eq(payment);

  const status = $("tx-status").value;
  if (status !== "all") params.status = eq(status);

  const account = $("tx-account").value;
  if (account) params.or = `(account_id.eq.${account},settled_account_id.eq.${account})`;

  const text = $("tx-search").value.trim().replace(/[*,()%]/g, " ").trim();
  if (text) params.label = `ilike.*${text}*`;

  return params;
}

function amountCell(row) {
  const out = row.flow === "depense";
  return `<span class="${out ? "amt-dep" : "amt-rec"}">${out ? "−" : "+"} ${money(Number(row.total_amount))}</span>`;
}

function transactionRowHTML(row, withActions) {
  const cancelled = row.status === "annule";
  const out = row.flow === "depense";

  return `
    <tr class="${cancelled ? "row-cancelled" : ""}">
      <td class="nowrap c-date">${formatDateTime(row.occurred_at)}</td>
      <td class="hide-sm c-hide">${escapeHTML(row.number)}</td>
      <td class="c-title">${escapeHTML(row.label)}${cancelled ? ` <span class="badge badge-dep">Annulée</span>` : ""}
        ${cancelled && row.cancel_reason ? `<br><small class="muted">${escapeHTML(row.cancel_reason)}</small>` : ""}</td>
      <td class="hide-sm c-hide"><span class="badge ${out ? "badge-dep" : "badge-rec"}">${out ? "Dépense" : "Recette"}</span></td>
      <td class="c-tag"><span class="badge badge-pay">${escapeHTML(PAYMENT_LABEL[row.payment_method] || row.payment_method)}</span></td>
      <td class="hide-md c-hide">${escapeHTML(accountName(row.account_id))}</td>
      <td class="hide-md c-hide">${escapeHTML(categoryName(row.category_id))}</td>
      <td class="hide-md c-hide">${escapeHTML(partyName(row.party_id))}</td>
      <td class="r nowrap c-amount">${cancelled ? `<s>${amountCell(row)}</s>` : amountCell(row)}</td>
      ${withActions ? `<td class="nowrap c-action">
        <button class="mini" type="button" data-receipt="${row.id}">Reçu</button>
        ${canManage() && !cancelled ? `<button class="mini mini-danger" type="button" data-cancel="${row.id}">Annuler</button>` : ""}
      </td>` : ""}
    </tr>
  `;
}

async function loadTransactions(resetPage = true) {
  fillTransactionFilters();
  if (resetPage) tx.page = 1;

  const run = ++tx.run;
  $("tx-body").innerHTML = `<tr><td colspan="10" class="empty">Chargement...</td></tr>`;

  try {
    const { rows, total } = await Api.selectPage("transactions", {
      ...txParams(),
      limit: tx.size,
      offset: (tx.page - 1) * tx.size
    });

    if (run !== tx.run) return;

    tx.rows = rows;
    tx.total = total == null ? rows.length : total;

    $("tx-body").innerHTML = rows.length
      ? rows.map(row => transactionRowHTML(row, true)).join("")
      : `<tr><td colspan="10" class="empty">Aucune opération pour ces critères.</td></tr>`;

    const pages = Math.max(1, Math.ceil(tx.total / tx.size));
    $("tx-count").textContent = `${tx.total} opération${tx.total > 1 ? "s" : ""} · page ${tx.page} sur ${pages}`;
    $("tx-prev").disabled = tx.page <= 1;
    $("tx-next").disabled = tx.page >= pages;
  } catch (error) {
    console.error(error);
    $("tx-body").innerHTML = `<tr><td colspan="10" class="empty">${escapeHTML(error.message)}</td></tr>`;
  }
}

function cancelTransaction(row) {
  openForm({
    title: `Annuler ${row.number}`,
    intro: "L'opération restera visible avec son motif, mais ne sera plus comptée dans les totaux.",
    fields: [{ name: "reason", label: "Motif de l'annulation", type: "text", required: true }],
    submit: "Annuler l'opération",
    onSubmit: async values => {
      if (values.reason.length < 3) throw new Error("Indiquez le motif de l'annulation.");
      await Api.rpc("cancel_transaction", { p_id: row.id, p_reason: values.reason });
      notify("Opération annulée.");
      await loadData(true);
      loadTransactions(false);
    }
  });
}

function csvCell(value) {
  return `"${String(value == null ? "" : value).replace(/"/g, '""')}"`;
}

async function exportTransactions() {
  setBusy(true);

  try {
    const all = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
      const { rows } = await Api.selectPage("transactions", { ...txParams(), limit: 1000, offset });
      all.push(...rows);
      if (rows.length < 1000) break;
    }

    const header = ["Numéro", "Date", "Type", "Libellé", "Mode de paiement", "Compte", "Catégorie", "Client / Fournisseur", "Montant", "Marge brute", "Statut"];
    const lines = all.map(row => [
      row.number,
      formatDateTime(row.occurred_at),
      row.flow === "depense" ? "Dépense" : "Recette",
      row.label,
      PAYMENT_LABEL[row.payment_method] || row.payment_method,
      accountName(row.account_id),
      categoryName(row.category_id),
      partyName(row.party_id),
      Number(row.total_amount),
      Number(row.gross_margin),
      row.status === "annule" ? "Annulée" : "Valide"
    ].map(csvCell).join(";"));

    const blob = new Blob(["\ufeff" + [header.map(csvCell).join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    saveFile(new File([blob], `transactions_${ymd(new Date())}.csv`, { type: "text/csv" }));
    notify(`${all.length} opération(s) exportée(s).`);
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(false);
  }
}

const treasury = { selected: null, run: 0 };

async function loadTreasury() {
  const run = ++treasury.run;
  $("treasury-cards").innerHTML = loadingHTML;

  try {
    const balances = await Api.select("account_balances", { select: "*", shop_id: eq(state.shop.id), order: "name.asc" });
    if (run !== treasury.run) return;

    const cash = balances.filter(account => account.kind !== "receivable");
    const receivable = balances.filter(account => account.kind === "receivable");
    const total = cash.reduce((sum, account) => sum + Number(account.balance), 0);

    if (!treasury.selected || !balances.some(account => account.account_id === treasury.selected)) {
      const first = cash.find(account => account.kind === "cash") || cash[0] || balances[0];
      treasury.selected = first ? first.account_id : null;
    }

    const card = account => `
      <button type="button" class="account-card ${account.account_id === treasury.selected ? "active" : ""}" data-account="${account.account_id}">
        <span class="account-logo">${accountLogo(account.kind)}</span>
        <span class="account-text">
          <small>${escapeHTML(KIND_LABEL[account.kind] || "")}</small>
          <b>${escapeHTML(account.name)}</b>
        </span>
        <strong class="${Number(account.balance) < 0 ? "amt-dep" : ""}">${money(Number(account.balance))}</strong>
      </button>`;

    $("treasury-cards").innerHTML = `
      <div class="account-total"><span>Argent disponible</span><strong>${money(total)}</strong></div>
      ${cash.map(card).join("")}
      ${receivable.map(card).join("")}
    `;

    loadMovements();
  } catch (error) {
    console.error(error);
    $("treasury-cards").innerHTML = "";
    notify(error.message, true);
  }
}

async function loadMovements() {
  if (!treasury.selected) return;

  const id = treasury.selected;
  const account = state.accounts.find(item => item.id === id);
  $("treasury-title").textContent = "Mouvements : " + (account ? getField(account, FIELD.account.name) : "compte");
  $("treasury-body").innerHTML = `<tr><td colspan="5" class="empty">Chargement...</td></tr>`;

  try {
    const { rows } = await Api.selectPage("transactions", {
      select: "*",
      shop_id: eq(state.shop.id),
      status: "eq.valide",
      or: `(account_id.eq.${id},settled_account_id.eq.${id})`,
      order: "occurred_at.desc",
      limit: 40
    });

    $("treasury-body").innerHTML = rows.length ? rows.map(row => {
      const reduces = row.settled_account_id === id;
      const outgoing = reduces || (row.account_id === id && row.flow === "depense");

      return `
        <tr>
          <td class="nowrap c-date">${formatDateTime(row.occurred_at)}</td>
          <td class="c-title">${escapeHTML(row.label)}</td>
          <td class="hide-sm c-hide">${escapeHTML(categoryName(row.category_id))}</td>
          <td class="hide-sm c-hide">${escapeHTML(partyName(row.party_id))}</td>
          <td class="r nowrap c-amount"><span class="${outgoing ? "amt-dep" : "amt-rec"}">${outgoing ? "−" : "+"} ${money(Number(row.total_amount))}</span></td>
        </tr>`;
    }).join("") : `<tr><td colspan="5" class="empty">Aucun mouvement sur ce compte.</td></tr>`;
  } catch (error) {
    $("treasury-body").innerHTML = `<tr><td colspan="5" class="empty">${escapeHTML(error.message)}</td></tr>`;
  }
}

function bindPageEvents() {
  $("menu-btn").addEventListener("click", openSidebar);

  document.querySelectorAll(".tab[data-page]").forEach(tab => {
    tab.addEventListener("click", () => showPage(tab.dataset.page));
  });
  $("tab-more").addEventListener("click", openSheet);

  $("more-sheet").addEventListener("click", event => {
    if (event.target.closest("[data-close-sheet]")) {
      closeSheet();
      return;
    }

    const item = event.target.closest("button");
    if (!item) return;

    if (item.dataset.page) {
      showPage(item.dataset.page);
    } else if (item.dataset.act) {
      closeSheet();
      $({ closing: "open-closing", refresh: "refresh", settings: "open-settings" }[item.dataset.act]).click();
    }
  });

  $("tx-filter-toggle").addEventListener("click", () => {
    const open = $("tx-filters").classList.toggle("open");
    $("tx-filter-toggle").setAttribute("aria-expanded", String(open));
  });
  $("scrim").addEventListener("click", closeSidebar);

  document.querySelectorAll(".nav-item[data-page]").forEach(item => {
    item.addEventListener("click", () => showPage(item.dataset.page));
  });

  $("form-modal").addEventListener("click", event => {
    if (event.target === $("form-modal")) closeModal();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") { closeModal(); closeSidebar(); closeSheet(); }
  });

  $("dash-presets").addEventListener("click", event => {
    const button = event.target.closest(".seg-btn");
    if (!button) return;
    dash.preset = button.dataset.preset;
    loadDashboard();
  });
  ["dash-from", "dash-to"].forEach(id => $(id).addEventListener("change", loadDashboard));
  $("dash-go-treasury").addEventListener("click", () => showPage("tresorerie"));
  $("dash-go-credits").addEventListener("click", () => showPage("creances"));

  ["tx-preset", "tx-flow", "tx-payment", "tx-status", "tx-account", "tx-from", "tx-to"].forEach(id => {
    $(id).addEventListener("change", () => {
      $("tx-custom").classList.toggle("hidden", $("tx-preset").value !== "custom");
      loadTransactions();
    });
  });

  let searchTimer = null;
  $("tx-search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadTransactions(), 350);
  });

  $("tx-prev").addEventListener("click", () => { tx.page--; loadTransactions(false); });
  $("tx-next").addEventListener("click", () => { tx.page++; loadTransactions(false); });
  $("tx-export").addEventListener("click", exportTransactions);

  $("tx-body").addEventListener("click", event => {
    const receipt = event.target.closest("[data-receipt]");
    const cancel = event.target.closest("[data-cancel]");

    if (receipt) {
      const row = tx.rows.find(item => item.id === receipt.dataset.receipt);
      if (row) openHistoryReceipt(toTransaction(row));
    }
    if (cancel) {
      const row = tx.rows.find(item => item.id === cancel.dataset.cancel);
      if (row) cancelTransaction(row);
    }
  });

  $("treasury-cards").addEventListener("click", event => {
    const card = event.target.closest("[data-account]");
    if (!card) return;
    treasury.selected = card.dataset.account;
    document.querySelectorAll(".account-card").forEach(item => item.classList.toggle("active", item === card));
    loadMovements();
  });
}
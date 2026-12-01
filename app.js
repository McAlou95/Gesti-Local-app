"use strict";

// Gesti-Local, caisse
// Les données sont dans la base Supabase de la boutique (voir api.js et config.js).
// Connexion, inscription et création de la boutique : auth.js.

// Stockage local
const store = {
  get(key, fallback = "") {
    try { const v = localStorage.getItem(key); return v === null ? fallback : v; }
    catch (e) { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, value); } catch (e) {} },
  remove(key) { try { localStorage.removeItem(key); } catch (e) {} }
};

// Champs utilisés par l'interface : les lignes de la base sont converties dans cette forme
const FIELD = {
  transaction: {
    label: "Libellé",
    type: "Type de Flux",
    amount: "Montant Total",
    purchase: "Prix d'Achat Unitaire",
    sale: "Prix de Vente Unitaire",
    quantity: "Quantité",
    payment: "Mode de Paiement",
    account: "Comptes_Tresorerie",
    category: "Categories_Comptables",
    tier: "Tiers_Clients_Fournisseurs",
    products: "Produits_Services",
    date: "Date & Heure",
    proof: "Justificatif",
    settlement: "Encaissement de créance"
  },
  product: {
    name: "Produits_Services",
    purchase: "Prix d'Achat Standard",
    sale: "Prix de Vente Standard"
  },
  line: {
    label: "Ligne",
    transaction: "Transaction",
    transactionBis: "Transactions",
    product: "Produit/Service",
    quantity: "Quantité",
    sale: "Prix unitaire",
    purchase: "Prix d'achat unitaire"
  },
  tier: {
    name: "Nom du Tiers",
    type: "Type de Tiers",
    phone: "Téléphone",
    address: "Adresse / Quartier"
  },
  account: {
    name: "Nom_Compte"
  },
  category: {
    name: "Nom_Categorie",
    type: "Type_Flux"
  }
};

const PAYMENT = {
  espece: { name: "Espèces", db: "especes", account: "Caisse Espèces", label: "Espèces" },
  wave: { name: "Wave", db: "wave", account: "Compte Wave", label: "Wave" },
  orange: { name: "Orange Money", db: "orange_money", account: "Compte Orange Money", label: "Orange Money" },
  credit: { name: "Crédit", db: "credit", account: "Créances clients", label: "Crédit client" }
};

const ROLE_LABEL = { owner: "Propriétaire", manager: "Gérant", cashier: "Caissier" };

const state = {
  products: [],
  tiers: [],
  accounts: [],
  categories: [],
  transactions: [],
  saleLines: [],
  currentType: "Recette",
  mode: "espece",
  categoryId: "",
  histFilter: "all",
  lastReceipt: null,
  receiptFormat: store.get("gl-receipt-format", "a4"),
  shop: null,
  role: null,
  user: null,
  draftRef: null,
  page: "caisse",
  balances: [],
  busy: false
};

const $ = id => document.getElementById(id);

// Utilitaires
function money(value) {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
    .format(Number(value) || 0).replace(/[\u202f\u00a0]/g, " ") + " FCFA";
}

function number(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

// Fait défiler un montant jusqu'à sa nouvelle valeur
function countTo(element, target) {
  const start = Number(element.dataset.value) || 0;
  element.dataset.value = target;
  cancelAnimationFrame(element.frame);

  if (start === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    element.textContent = money(target);
    return;
  }

  const begin = performance.now();
  const step = now => {
    const t = Math.min(1, (now - begin) / 350);
    element.textContent = money(start + (target - start) * (1 - Math.pow(1 - t, 3)));
    if (t < 1) element.frame = requestAnimationFrame(step);
  };
  element.frame = requestAnimationFrame(step);
}

let flashTimer = null;
function flashSuccess(receipt) {
  const box = $("flash");
  $("flash-title").textContent = receipt.type === "Dépense" ? "Dépense enregistrée" : "Vente enregistrée";
  $("flash-sub").textContent = money(receipt.amount);
  box.classList.toggle("dep", receipt.type === "Dépense");
  box.classList.remove("hidden");
  box.style.animation = "none";
  void box.offsetWidth;
  box.style.animation = "";
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => box.classList.add("hidden"), 1500);
}

let toastTimer = null;
function notify(message, error = false) {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = "toast show" + (error ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), error ? 6000 : 3500);
}

function setBusy(value) {
  state.busy = value;
  $("busy").classList.toggle("hidden", !value);
  $("validate").disabled = value;
  $("validate-receipt").disabled = value;
}

const isExpense = () => state.currentType === "Dépense";

// Conversion des lignes de la base dans la forme utilisée par l'interface
const FLOW_LABEL = { recette: "Recette", depense: "Dépense" };
const PAYMENT_LABEL = { especes: "Espèces", wave: "Wave", orange_money: "Orange Money", credit: "Crédit", banque: "Banque" };

const eq = value => "eq." + value;

function toProduct(row) {
  return {
    id: row.id,
    fields: {
      [FIELD.product.name]: row.name,
      [FIELD.product.purchase]: Number(row.purchase_price),
      [FIELD.product.sale]: Number(row.sale_price)
    }
  };
}

function toTier(row) {
  return {
    id: row.id,
    fields: {
      [FIELD.tier.name]: row.name,
      [FIELD.tier.type]: row.kind === "fournisseur" ? "Fournisseur" : "Client",
      [FIELD.tier.phone]: row.phone || "",
      [FIELD.tier.address]: row.address || ""
    }
  };
}

function toAccount(row) {
  return { id: row.id, fields: { [FIELD.account.name]: row.name } };
}

function toCategory(row) {
  return {
    id: row.id,
    fields: {
      [FIELD.category.name]: row.name,
      [FIELD.category.type]: FLOW_LABEL[row.flow]
    }
  };
}

function toTransaction(row) {
  return {
    id: row.id,
    number: row.number,
    createdTime: row.created_at,
    fields: {
      [FIELD.transaction.label]: row.label,
      [FIELD.transaction.type]: FLOW_LABEL[row.flow],
      [FIELD.transaction.amount]: Number(row.total_amount),
      [FIELD.transaction.payment]: PAYMENT_LABEL[row.payment_method] || row.payment_method,
      [FIELD.transaction.account]: [row.account_id],
      [FIELD.transaction.category]: [row.category_id],
      [FIELD.transaction.tier]: row.party_id ? [row.party_id] : [],
      [FIELD.transaction.date]: row.occurred_at,
      [FIELD.transaction.settlement]: Boolean(row.is_settlement)
    }
  };
}

function getField(record, field) {
  return record?.fields?.[field];
}

function findByName(records, field, name) {
  const target = normalize(name);
  if (!target) return undefined;
  return records.find(record =>
    normalize(getField(record, field)) === target
  );
}


function linkedRecords(record, field, list) {
  const value = getField(record, field);
  if (!Array.isArray(value)) return [];
  return value
    .map(item => list.find(r => r.id === (typeof item === "object" ? item.id : item)))
    .filter(Boolean);
}

function linkedNames(record, field, list, nameField) {
  const value = getField(record, field);
  if (!Array.isArray(value)) return "";
  return value.map(item => {
    const id = typeof item === "object" ? item.id : item;
    const found = list.find(r => r.id === id);
    return found ? getField(found, nameField) : (typeof item === "object" ? item.name : "");
  }).filter(Boolean).join(", ");
}

// Logos des modes de paiement
const LOGOS = {
  whatsapp: '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M16.02 3C8.85 3 3.02 8.82 3.02 15.99c0 2.29.6 4.53 1.74 6.51L3 29l6.68-1.74a13 13 0 0 0 6.33 1.62h.01c7.17 0 13-5.83 13-13S23.19 3 16.02 3zm0 23.68c-1.95 0-3.86-.52-5.53-1.5l-.4-.24-3.97 1.04 1.06-3.87-.26-.4a10.63 10.63 0 0 1-1.63-5.72c0-5.91 4.81-10.72 10.73-10.72 2.86 0 5.55 1.12 7.57 3.14a10.65 10.65 0 0 1 3.14 7.58c0 5.91-4.81 10.72-10.71 10.72zm5.88-8.03c-.32-.16-1.9-.94-2.2-1.05-.3-.11-.51-.16-.72.16-.21.32-.83 1.05-1.02 1.26-.19.21-.38.24-.7.08-.32-.16-1.35-.5-2.57-1.59-.95-.85-1.59-1.9-1.78-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.38.48-.56.16-.19.21-.32.32-.54.11-.21.05-.4-.03-.56-.08-.16-.72-1.73-.99-2.37-.26-.62-.52-.53-.72-.54h-.61c-.21 0-.56.08-.86.4-.3.32-1.13 1.1-1.13 2.67s1.16 3.1 1.32 3.31c.16.21 2.28 3.48 5.53 4.88.77.33 1.37.53 1.84.68.77.24 1.47.21 2.02.13.62-.09 1.9-.78 2.17-1.53.27-.75.27-1.4.19-1.53-.08-.13-.29-.21-.61-.37z"/></svg>',
  espece: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#1f9d63"/><rect x="6" y="12" width="28" height="16" rx="3" fill="none" stroke="#fff" stroke-width="2.5"/><circle cx="20" cy="20" r="4" fill="#fff"/></svg>',
  wave: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#1dc8ff"/><path d="M6 23c4-9 7-9 10-3s6 6 9-2 5-5 9 0" stroke="#fff" stroke-width="3.6" fill="none" stroke-linecap="round"/></svg>',
  orange: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#ff7900"/><text x="20" y="24" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff" font-family="Arial,sans-serif">orange</text><text x="20" y="33" text-anchor="middle" font-size="6" font-weight="700" fill="#000" font-family="Arial,sans-serif">money</text></svg>',
  credit: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#d49a06"/><rect x="9" y="7" width="22" height="26" rx="3" fill="none" stroke="#fff" stroke-width="2.5"/><path d="M14 15h12M14 21h12M14 27h7" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>'
};

// Logos : pour les mettre à jour, remplacez les fichiers du dossier images/ (mêmes noms).
// Si un fichier est introuvable, le dessin de secours ci-dessus est utilisé.
const LOGO_FILE = "images/GESTI-LOCAL_logo.png";
const LOGO_FILES = {
  wave: "images/logo_wave.png",
  orange: "images/logo_orange_money_1.png"
};

// Le logo du reçu est converti en image intégrée pour que le PDF soit fiable.
let receiptLogo = null;

function prepareReceiptLogo() {
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 520;
      canvas.height = Math.round(520 * image.height / image.width);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      receiptLogo = canvas.toDataURL("image/png");
    } catch (error) {
      receiptLogo = null;
    }
  };
  image.src = LOGO_FILE;
}

function logoForReceipt() {
  return receiptLogo || LOGO_DATA;
}

function paintLogos() {
  document.querySelectorAll(".mode").forEach(button => {
    const mode = button.dataset.m;
    const box = button.querySelector(".lg");
    box.innerHTML = LOGOS[mode];

    if (LOGO_FILES[mode]) {
      const image = new Image();
      image.alt = "";
      image.onload = () => {
        box.innerHTML = "";
        box.appendChild(image);
      };
      image.src = LOGO_FILES[mode];
    }
  });

  document.querySelectorAll(".wa-ico").forEach(el => { el.innerHTML = LOGOS.whatsapp; });
}


// Chargement des données
async function loadData(silent = false) {
  if (!state.shop) return;

  setBusy(true);

  try {
    const shop = eq(state.shop.id);

    const [products, tiers, accounts, categories, transactions, balances] = await Promise.all([
      Api.select("products", { select: "*", shop_id: shop, active: "eq.true", order: "name.asc" }),
      Api.select("parties", { select: "*", shop_id: shop, active: "eq.true", order: "name.asc" }),
      Api.select("accounts", { select: "*", shop_id: shop, active: "eq.true", order: "name.asc" }),
      Api.select("categories", { select: "*", shop_id: shop, active: "eq.true", order: "name.asc" }),
      Api.select("transactions", { select: "*", shop_id: shop, status: "eq.valide", order: "occurred_at.desc", limit: 500 }),
      Api.select("account_balances", { select: "*", shop_id: shop, order: "name.asc" })
    ]);

    state.products = products.map(toProduct);
    state.tiers = tiers.map(toTier);
    state.accounts = accounts.map(toAccount);
    state.categories = categories.map(toCategory);
    state.transactions = transactions.map(toTransaction);
    state.balances = balances;

    if (!state.categoryId) state.categoryId = defaultCategory();

    renderCategories();
    renderAccounts();
    renderExpress();
    renderHistory();
    updateDashboard();
    renderBalances();

    setStatus("Connecté", "ok");
    if (!silent) notify("Données actualisées.");
  } catch (error) {
    console.error(error);
    setStatus("Erreur de connexion", "ko");
    notify(error.message, true);
  } finally {
    setBusy(false);
  }
}

// Soldes des comptes, affichés en haut de la caisse
function renderBalances() {
  const box = $("balance-strip");

  if (!state.balances.length || state.role === "cashier") {
    box.classList.add("hidden");
    return;
  }

  const order = { cash: 0, wave: 1, orange_money: 2, bank: 3, receivable: 4 };
  const shown = state.balances
    .filter(account => account.kind !== "bank" && account.kind !== "other" || Number(account.balance) !== 0)
    .sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));

  box.innerHTML = shown.map(account => `
    <div class="balance ${account.kind === "receivable" ? "balance-credit" : ""}">
      <span class="balance-logo">${accountLogo(account.kind)}</span>
      <span class="balance-text">
        <small>${account.kind === "receivable" ? "Crédits à recevoir" : escapeHTML(KIND_LABEL[account.kind] || account.name)}</small>
        <strong class="${Number(account.balance) < 0 ? "amt-dep" : ""}">${money(Number(account.balance))}</strong>
      </span>
    </div>
  `).join("");

  box.classList.remove("hidden");
}

// Mise à jour automatique : un caissier vend pendant que le propriétaire regarde ses soldes
let liveTimer = null;

async function refreshLive() {
  if (!state.shop || state.busy || document.hidden || navigator.onLine === false) return;

  try {
    const shop = eq(state.shop.id);
    const [balances, transactions] = await Promise.all([
      Api.select("account_balances", { select: "*", shop_id: shop, order: "name.asc" }),
      Api.select("transactions", { select: "*", shop_id: shop, status: "eq.valide", order: "occurred_at.desc", limit: 500 })
    ]);

    state.balances = balances;
    state.transactions = transactions.map(toTransaction);
    renderBalances();
    updateDashboard();
    renderHistory();
  } catch (error) {
    console.warn("Mise à jour automatique impossible :", error.message);
  }
}

function startLive() {
  if (liveTimer) return;

  liveTimer = window.setInterval(refreshLive, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshLive();
  });
}

function setStatus(text, kind) {
  const el = $("connection-status");
  el.innerHTML = `<i class="dot"></i><span class="txt">${escapeHTML(text)}</span>`;
  el.className = "status" + (kind ? " " + kind : "");
  el.title = text;
}

// Catégories cliquables
function categoriesForFlux(flux) {
  const target = normalize(flux);

  return state.categories.filter(record => {
    const name = String(getField(record, FIELD.category.name) || "").trim();
    return name && normalize(getField(record, FIELD.category.type)).includes(target);
  });
}

function defaultCategory() {
  if (state.currentType !== "Recette") return "";
  const found = categoriesForFlux("Recette").find(record => {
    const name = normalize(getField(record, FIELD.category.name));
    return name.includes("vente") && name.includes("march");
  });
  return found ? found.id : "";
}

function renderCategories() {
  const box = $("cat-chips");
  const list = categoriesForFlux(state.currentType);

  let html = list.map(record => `
    <button type="button" class="chip ${record.id === state.categoryId ? "active" : ""}" data-id="${record.id}">
      ${escapeHTML(getField(record, FIELD.category.name))}
    </button>
  `).join("");

  if (!list.length) html = '<span class="muted">Aucune catégorie pour le moment.</span>';

  if (state.role === "owner" || state.role === "manager") {
    html += '<button type="button" class="chip chip-add" data-cat-action="custom">+ Nouvelle catégorie</button>';
  }

  box.innerHTML = html;
}


async function addCustomCategory() {
  const name = (window.prompt(`Nom de la nouvelle catégorie (${state.currentType}) :`) || "").trim();
  if (!name || state.busy) return;

  if (findByName(state.categories, FIELD.category.name, name)) {
    notify("Cette catégorie existe déjà.", true);
    return;
  }

  setBusy(true);

  try {
    const row = await Api.insert("categories", {
      shop_id: state.shop.id,
      name,
      flow: normalize(state.currentType)
    });
    state.categories.push(toCategory(row));
    state.categoryId = row.id;
    renderCategories();
    notify("Catégorie ajoutée.");
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(false);
  }
}

// Comptes de trésorerie
function renderAccounts() {
  const select = $("compte");
  select.innerHTML = "";

  state.accounts.forEach(account => {
    const name = getField(account, FIELD.account.name);
    if (!name) return;
    const option = document.createElement("option");
    option.value = account.id;
    option.textContent = name;
    select.appendChild(option);
  });

  applyModeAccount();
}

function accountForMode(modeKey) {
  const payment = PAYMENT[modeKey];
  let account = findByName(state.accounts, FIELD.account.name, payment.account);

  if (!account && modeKey === "credit") {
    account = state.accounts.find(record =>
      normalize(getField(record, FIELD.account.name)).includes("creance")
    );
  }
  return account;
}

function applyModeAccount() {
  const account = accountForMode(state.mode);
  if (account) $("compte").value = account.id;
}

// Suggestions sous les champs
function attachSuggest(input, box, getItems, onPick) {
  function render() {
    const query = input.value.trim();
    const items = getItems(query);
    const exact = items.some(item => normalize(item.label) === normalize(query));

    let html = items.map((item, index) => `
      <button type="button" data-i="${index}">
        <span>${escapeHTML(item.label)}</span><small>${escapeHTML(item.sub || "")}</small>
      </button>
    `).join("");

    if (query && !exact) {
      html = `<button type="button" data-new="1" class="new">
        <span>+ Utiliser « ${escapeHTML(query)} » comme nouveau</span>
        <small>sera créé automatiquement</small></button>` + html;
    }

    box.innerHTML = html;
    box._items = items;
    box.classList.toggle("hidden", !html);
  }

  input.addEventListener("focus", render);
  input.addEventListener("input", render);
  input.addEventListener("blur", () => setTimeout(() => box.classList.add("hidden"), 150));

  box.addEventListener("mousedown", event => {
    event.preventDefault();
    const button = event.target.closest("button");
    if (!button) return;
    if (!button.dataset.new) onPick(box._items[Number(button.dataset.i)]);
    box.classList.add("hidden");
  });
}

function productItems(query) {
  const q = normalize(query);
  return state.products
    .filter(p => getField(p, FIELD.product.name) && normalize(getField(p, FIELD.product.name)).includes(q))
    .slice(0, 30)
    .map(p => ({
      record: p,
      label: getField(p, FIELD.product.name) || "",
      sub: number(getField(p, FIELD.product.sale)) ? money(getField(p, FIELD.product.sale)) : ""
    }));
}

function tierItems(query) {
  const q = normalize(query);
  return state.tiers
    .filter(t => getField(t, FIELD.tier.name) && normalize(getField(t, FIELD.tier.name)).includes(q))
    .slice(0, 30)
    .map(t => ({
      record: t,
      label: getField(t, FIELD.tier.name) || "",
      sub: String(getField(t, FIELD.tier.type) || "")
    }));
}

function pickProduct(item) {
  const product = item.record;
  $("r-lib").value = getField(product, FIELD.product.name) || "";
  const sale = number(getField(product, FIELD.product.sale));
  if (sale > 0) $("r-pu").value = sale;
  $("r-pa").value = number(getField(product, FIELD.product.purchase));
  updateTotals();
  $("r-pu").focus();
}

function pickTier(item) {
  const tier = item.record;
  $("tiers-nom").value = getField(tier, FIELD.tier.name) || "";
  $("c-tel").value = getField(tier, FIELD.tier.phone) || "";
  $("c-adr").value = getField(tier, FIELD.tier.address) || "";
}

// Panier de vente
function selectedProduct() {
  return findByName(state.products, FIELD.product.name, $("r-lib").value);
}

// Lit la ligne en cours de saisie. Retourne null si elle est vide.
function readCurrentLine() {
  const name = $("r-lib").value.trim();
  const priceText = $("r-pu").value.trim();

  if (!name && !priceText) return null;
  if (!name) throw new Error("Écrivez ou choisissez le produit / service.");

  const quantity = number($("r-qte").value);
  const salePrice = number(priceText);
  const purchasePrice = number($("r-pa").value);

  if (!priceText) throw new Error("Indiquez le prix unitaire.");
  if (quantity <= 0 || salePrice < 0 || purchasePrice < 0) {
    throw new Error("Vérifiez la quantité et les prix saisis.");
  }

  const product = selectedProduct();

  return {
    productId: product ? product.id : null,
    name: product ? getField(product, FIELD.product.name) : name,
    quantity,
    salePrice,
    purchasePrice,
    subtotal: quantity * salePrice
  };
}

function addSaleLine() {
  try {
    const line = readCurrentLine();
    if (!line) {
      notify("Écrivez d'abord un produit et son prix.", true);
      return;
    }

    state.saleLines.push(line);

    $("r-lib").value = "";
    $("r-qte").value = "1";
    $("r-pu").value = "";
    $("r-pa").value = "0";

    renderSaleLines();
    $("r-lib").focus();
  } catch (error) {
    notify(error.message, true);
  }
}

function collectSaleLines() {
  const lines = [...state.saleLines];
  const pending = readCurrentLine();
  if (pending) lines.push(pending);
  return lines;
}

function renderSaleLines() {
  const tbody = $("lines");

  if (!state.saleLines.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty">Aucun article ajouté.</td></tr>';
  } else {
    tbody.innerHTML = state.saleLines.map((line, index) => `
      <tr>
        <td>${escapeHTML(line.name)}</td>
        <td>
          <span class="q-cell">
            <button type="button" data-step="-1" data-index="${index}" aria-label="Moins">−</button>
            ${line.quantity}
            <button type="button" data-step="1" data-index="${index}" aria-label="Plus">+</button>
          </span>
        </td>
        <td>${money(line.salePrice)}</td>
        <td>${money(line.subtotal)}</td>
        <td><button type="button" class="remove-line" data-index="${index}" aria-label="Retirer">×</button></td>
      </tr>
    `).join("");
  }

  renderExpress();
  updateTotals();
}

function changeLineQuantity(index, step) {
  const line = state.saleLines[index];
  if (!line) return;
  line.quantity = Math.max(1, line.quantity + step);
  line.subtotal = line.quantity * line.salePrice;
  renderSaleLines();
}

// Les articles les plus vendus d'abord, d'après les libellés de l'historique.
function expressProducts() {
  const labels = state.transactions.map(r => normalize(getField(r, FIELD.transaction.label)));

  return state.products
    .filter(p => getField(p, FIELD.product.name))
    .map(p => {
      const key = normalize(getField(p, FIELD.product.name));
      return { record: p, uses: labels.filter(label => label.includes(key)).length };
    })
    .sort((a, b) => b.uses - a.uses)
    .slice(0, 10)
    .map(item => item.record);
}

function renderExpress() {
  const list = expressProducts();
  $("express-box").classList.toggle("hidden", !list.length);

  $("express").innerHTML = list.map(product => {
    const inCart = state.saleLines
      .filter(line => line.productId === product.id)
      .reduce((sum, line) => sum + line.quantity, 0);
    const price = number(getField(product, FIELD.product.sale));

    return `
      <button type="button" class="xp" data-id="${product.id}">
        ${inCart ? `<i>${inCart}</i>` : ""}
        <b>${escapeHTML(getField(product, FIELD.product.name))}</b>
        <span>${price ? money(price) : "Prix à saisir"}</span>
      </button>
    `;
  }).join("");
}

function addExpress(id) {
  const product = state.products.find(p => p.id === id);
  if (!product) return;

  const salePrice = number(getField(product, FIELD.product.sale));

  // Sans prix standard, on remplit le formulaire et on place le curseur sur le prix.
  if (salePrice <= 0) {
    pickProduct({ record: product });
    return;
  }

  const existing = state.saleLines.find(line => line.productId === id && line.salePrice === salePrice);

  if (existing) {
    existing.quantity += 1;
    existing.subtotal = existing.quantity * existing.salePrice;
  } else {
    state.saleLines.push({
      productId: id,
      name: getField(product, FIELD.product.name),
      quantity: 1,
      salePrice,
      purchasePrice: number(getField(product, FIELD.product.purchase)),
      subtotal: salePrice
    });
  }

  renderSaleLines();
}

function removeSaleLine(index) {
  state.saleLines.splice(index, 1);
  renderSaleLines();
}

function updateTotals() {
  const quantity = number($("r-qte").value);
  const price = number($("r-pu").value);
  $("r-tot").value = money(quantity * price);

  let total;
  if (isExpense()) {
    total = number($("dep-montant").value);
  } else {
    total = state.saleLines.reduce((sum, line) => sum + line.subtotal, 0);
    if ($("r-lib").value.trim() && price > 0 && quantity > 0) total += quantity * price;
  }

  countTo($("total"), total);
}

// Recette / Dépense
function setFlux(type) {
  state.currentType = type;
  const expense = isExpense();

  document.body.classList.toggle("dep", expense);
  document.querySelectorAll(".flux-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.flux === type);
  });

  $("recette-panel").classList.toggle("hidden", expense);
  $("depense-panel").classList.toggle("hidden", !expense);
  $("note-box").classList.toggle("hidden", expense);
  $("m-credit").classList.toggle("hidden", expense);

  $("mode-title").textContent = expense ? "Décaissement (d'où sort l'argent)" : "Règlement";
  $("tiers-title").textContent = expense ? "Fournisseur ou bénéficiaire (facultatif)" : "Client (obligatoire pour un crédit)";
  $("tiers-label").textContent = expense ? "Nom du fournisseur" : "Nom du client";
  $("tiers-nom").placeholder = expense ? "Senelec, SDE, propriétaire..." : "Client comptoir";
  $("cat-title").textContent = expense ? "Catégorie de la dépense" : "Catégorie de la recette";
  $("validate-label").textContent = expense ? "Valider la dépense" : "Valider";
  $("receipt-label").textContent = expense ? "Dépense + reçu" : "Valider + reçu";

  if (expense && state.mode === "credit") state.mode = "espece";

  state.categoryId = defaultCategory();
  renderCategories();
  setMode(state.mode);
  updateTotals();

  (expense ? $("dep-lib") : $("r-lib")).focus();
}

function setMode(modeKey) {
  state.mode = modeKey;
  document.querySelectorAll(".mode").forEach(button => {
    button.classList.toggle("active", button.dataset.m === modeKey);
  });
  $("credit-info").classList.toggle("hidden", modeKey !== "credit");
  applyModeAccount();
}

// Comptes et catégories choisis
function getAccountForPayment(paymentKey) {
  const payment = PAYMENT[paymentKey];
  if (!payment) throw new Error("Mode de paiement inconnu.");

  const chosen = state.accounts.find(record => record.id === $("compte").value);
  const account = chosen || accountForMode(paymentKey);

  if (!account) {
    throw new Error(`Compte de trésorerie introuvable : ${payment.account}. Vérifiez les comptes de la boutique.`);
  }

  return account;
}

function getSelectedCategory() {
  const category = state.categories.find(record => record.id === state.categoryId);

  if (!category) {
    throw new Error("Choisissez une catégorie comptable.");
  }

  return category;
}

function getTypedTierName() {
  return $("tiers-nom").value.trim();
}








function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Même identifiant tant que l'opération n'est pas enregistrée : un envoi répété
// après une coupure de réseau ne crée jamais de doublon.
function currentRef() {
  if (!state.draftRef) state.draftRef = uuid();
  return state.draftRef;
}

// Les photos sont réduites (1600 px, JPEG) pour rester légères.
function prepareProof(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error("fichier trop lourd (5 Mo maximum)."));
        return;
      }
      resolve({ blob: file, name: file.name });
      return;
    }

    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);

      canvas.toBlob(blob => {
        if (blob) resolve({ blob, name: file.name.replace(/\.[^.]+$/, "") + ".jpg" });
        else reject(new Error("image illisible."));
      }, "image/jpeg", 0.82);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image illisible."));
    };

    image.src = url;
  });
}

async function uploadProof(file) {
  const { blob, name } = await prepareProof(file);
  const safe = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
  const path = `${state.shop.id}/${uuid()}-${safe}`;

  await Api.upload("proofs", path, blob);
  return path;
}

async function saveSale() {
  const lines = collectSaleLines();

  if (!lines.length) {
    throw new Error("Ajoutez au moins un article à la vente.");
  }

  const paymentKey = state.mode;
  const partyName = getTypedTierName();

  if (paymentKey === "credit" && !partyName) {
    $("tiers-nom").focus();
    throw new Error("Indiquez le nom du client pour une vente à crédit.");
  }

  const category = getSelectedCategory();
  const account = getAccountForPayment(paymentKey);

  // Une seule opération côté base : la vente, ses lignes, le client et les nouveaux produits
  const result = await Api.rpc("record_sale", {
    p_shop: state.shop.id,
    p_lines: lines.map(line => ({
      name: line.name,
      quantity: line.quantity,
      unit_price: line.salePrice,
      unit_cost: line.purchasePrice,
      product_id: line.productId
    })),
    p_payment: PAYMENT[paymentKey].db,
    p_account: account.id,
    p_category: category.id,
    p_party_name: partyName || null,
    p_party_phone: $("c-tel").value.trim() || null,
    p_party_address: $("c-adr").value.trim() || null,
    p_note: $("note").value.trim() || null,
    p_client_ref: currentRef()
  });

  const summary = lines.map(line => `${line.name} x ${line.quantity}`).join(", ");

  const receipt = {
    id: result.id,
    number: result.number,
    type: "Recette",
    label: `Vente : ${summary}`,
    amount: Number(result.total),
    payment: PAYMENT[paymentKey].name,
    account: getField(account, FIELD.account.name) || "",
    category: getField(category, FIELD.category.name) || "",
    date: result.occurred_at,
    lines: lines.map(line => ({ ...line })),
    tier: partyName,
    phone: $("c-tel").value.trim(),
    address: $("c-adr").value.trim()
  };

  state.transactions.unshift(toTransaction({
    id: result.id,
    number: result.number,
    label: receipt.label,
    flow: "recette",
    total_amount: result.total,
    payment_method: PAYMENT[paymentKey].db,
    account_id: account.id,
    category_id: category.id,
    party_id: result.party_id,
    occurred_at: result.occurred_at,
    created_at: result.occurred_at,
    is_settlement: false
  }));

  if (result.duplicate) notify("Cette vente était déjà enregistrée.");
  finishOperation(receipt);
}

async function saveExpense() {
  const label = $("dep-lib").value.trim();
  const amount = number($("dep-montant").value);
  const paymentKey = state.mode;

  if (!label) throw new Error("Saisissez le libellé de la dépense.");
  if (amount <= 0) throw new Error("Saisissez un montant valide.");

  const category = getSelectedCategory();
  const account = getAccountForPayment(paymentKey);
  const partyName = getTypedTierName();
  const file = $("dep-file").files[0];

  // Le justificatif est envoyé d'abord ; un échec n'empêche pas d'enregistrer la dépense.
  let proofPath = null;
  let proofWarning = "";

  if (file) {
    try {
      proofPath = await uploadProof(file);
    } catch (error) {
      proofWarning = `Dépense enregistrée, mais justificatif non envoyé : ${error.message}`;
    }
  }

  const result = await Api.rpc("record_expense", {
    p_shop: state.shop.id,
    p_label: label,
    p_amount: amount,
    p_payment: PAYMENT[paymentKey].db,
    p_account: account.id,
    p_category: category.id,
    p_party_name: partyName || null,
    p_party_phone: $("c-tel").value.trim() || null,
    p_party_address: $("c-adr").value.trim() || null,
    p_note: null,
    p_proof_path: proofPath,
    p_client_ref: currentRef()
  });

  const receipt = {
    id: result.id,
    number: result.number,
    type: "Dépense",
    label,
    amount: Number(result.total),
    payment: PAYMENT[paymentKey].name,
    account: getField(account, FIELD.account.name) || "",
    category: getField(category, FIELD.category.name) || "",
    date: result.occurred_at,
    lines: [{ name: label, quantity: 1, salePrice: amount, subtotal: amount }],
    tier: partyName,
    phone: $("c-tel").value.trim(),
    address: $("c-adr").value.trim(),
    proof: proofPath ? file.name : ""
  };

  state.transactions.unshift(toTransaction({
    id: result.id,
    number: result.number,
    label,
    flow: "depense",
    total_amount: result.total,
    payment_method: PAYMENT[paymentKey].db,
    account_id: account.id,
    category_id: category.id,
    party_id: result.party_id,
    occurred_at: result.occurred_at,
    created_at: result.occurred_at,
    is_settlement: false
  }));

  if (result.duplicate) notify("Cette dépense était déjà enregistrée.");
  finishOperation(receipt);
  if (proofWarning) notify(proofWarning, true);
}


function finishOperation(receipt) {
  state.lastReceipt = receipt;
  state.pendingReceipt = receipt;
  state.draftRef = null;
  resetForm();
  showLastOperation(receipt);
  renderHistory();
  updateDashboard();
  flashSuccess(receipt);

  // Relecture discrète : produits et clients créés par l'opération.
  window.setTimeout(() => loadData(true), 800);
}


async function submitOperation(withReceipt) {
  if (state.busy) return;

  state.pendingReceipt = null;
  setBusy(true);

  try {
    if (isExpense()) {
      await saveExpense();
    } else {
      await saveSale();
    }
    if (withReceipt && state.pendingReceipt) showReceipt(state.pendingReceipt);
  } catch (error) {
    console.error(error);
    notify(error.message, true);
  } finally {
    setBusy(false);
  }
}

function resetForm() {
  state.saleLines = [];
  ["r-lib", "r-pu", "tiers-nom", "c-tel", "c-adr", "note", "dep-lib", "dep-montant", "dep-file"]
    .forEach(id => { $(id).value = ""; });
  $("r-qte").value = "1";
  $("r-pa").value = "0";

  state.mode = "espece";
  state.categoryId = defaultCategory();
  renderCategories();
  renderSaleLines();
  setMode("espece");
}

// Tableau de bord du jour
function transactionAmount(record) {
  return number(getField(record, FIELD.transaction.amount));
}

function transactionDate(record) {
  const value = getField(record, FIELD.transaction.date) || record.createdTime;
  return value ? new Date(value) : null;
}

function isToday(date) {
  if (!date || Number.isNaN(date.getTime())) return false;

  const now = new Date();
  return date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
}

function countText(n) {
  return `${n} opération${n > 1 ? "s" : ""}`;
}

// Date et heure affichées dans la carte « Solde du jour »
function updateClock() {
  const now = new Date();
  const day = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const time = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  $("k-date").textContent = `${day} · ${time}`;
}

function updateDashboard() {
  let recettes = 0, depenses = 0, nbRec = 0, nbDep = 0;

  state.transactions.forEach(record => {
    if (!isToday(transactionDate(record))) return;
    if (getField(record, FIELD.transaction.settlement)) return;

    const amount = transactionAmount(record);
    const type = normalize(getField(record, FIELD.transaction.type));

    if (type === "recette") { recettes += amount; nbRec++; }
    if (type === "depense") { depenses += amount; nbDep++; }
  });

  const solde = recettes - depenses;

  countTo($("k-rec"), recettes);
  countTo($("k-dep"), depenses);
  countTo($("k-sol"), solde);
  $("k-rec-n").textContent = countText(nbRec);
  $("k-dep-n").textContent = countText(nbDep);
  updateClock();

  $("kpi-sol").classList.toggle("pos", solde > 0);
  $("kpi-sol").classList.toggle("neg", solde < 0);
}

// Historique récent
function renderHistory() {
  const tbody = $("history");
  const query = normalize($("h-search").value);

  const records = [...state.transactions]
    .filter(record => {
      const type = normalize(getField(record, FIELD.transaction.type));
      if (state.histFilter !== "all" && type !== state.histFilter) return false;
      if (!query) return true;
      const text = normalize(
        `${getField(record, FIELD.transaction.label) || ""} ${getField(record, FIELD.transaction.payment) || ""} ${type}`
      );
      return text.includes(query);
    })
    .sort((a, b) => (transactionDate(b)?.getTime() || 0) - (transactionDate(a)?.getTime() || 0))
    .slice(0, 30);

  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">Aucune opération trouvée.</td></tr>';
    return;
  }

  tbody.innerHTML = records.map(record => {
    const date = transactionDate(record);
    const dateText = date && !Number.isNaN(date.getTime())
      ? date.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
      : "-";

    const type = getField(record, FIELD.transaction.type) || "";
    const expense = normalize(type) === "depense";
    const label = getField(record, FIELD.transaction.label) || "";
    const payment = getField(record, FIELD.transaction.payment) || "";
    const amount = transactionAmount(record);

    return `
      <tr>
        <td>${escapeHTML(dateText)}</td>
        <td>${escapeHTML(label)}</td>
        <td><span class="badge ${expense ? "badge-dep" : "badge-rec"}">${escapeHTML(type)}</span></td>
        <td><span class="badge badge-pay">${escapeHTML(payment)}</span></td>
        <td class="r ${expense ? "amt-dep" : "amt-rec"}">${expense ? "−" : "+"} ${money(amount)}</td>
        <td><button class="mini" type="button" data-receipt="${record.id}">Reçu</button></td>
      </tr>
    `;
  }).join("");
}

function showLastOperation(receipt) {
  const expense = receipt.type === "Dépense";
  $("last-operation").innerHTML = `
    <strong>${escapeHTML(receipt.label)}</strong><br>
    <span class="badge ${expense ? "badge-dep" : "badge-rec"}">${escapeHTML(receipt.type)}</span>
    <strong class="${expense ? "amt-dep" : "amt-rec"}">${money(receipt.amount)}</strong><br>
    Paiement : ${escapeHTML(receipt.payment)}${receipt.tier ? " · " + escapeHTML(receipt.tier) : ""}
  `;
  $("print-last").disabled = false;
}

function receiptFromRecord(record, lines) {
  const type = getField(record, FIELD.transaction.type) || "Recette";
  const label = getField(record, FIELD.transaction.label) || "";
  const amount = transactionAmount(record);
  const date = transactionDate(record);
  const tierRecord = linkedRecords(record, FIELD.transaction.tier, state.tiers)[0];

  return {
    id: record.id,
    number: record.number,
    type,
    label,
    amount,
    payment: getField(record, FIELD.transaction.payment) || "",
    account: linkedNames(record, FIELD.transaction.account, state.accounts, FIELD.account.name),
    category: linkedNames(record, FIELD.transaction.category, state.categories, FIELD.category.name),
    date: date ? date.toISOString() : new Date().toISOString(),
    lines: lines && lines.length ? lines : [{ name: label, quantity: 1, salePrice: amount, subtotal: amount }],
    tier: linkedNames(record, FIELD.transaction.tier, state.tiers, FIELD.tier.name),
    phone: tierRecord ? getField(tierRecord, FIELD.tier.phone) || "" : "",
    address: tierRecord ? getField(tierRecord, FIELD.tier.address) || "" : ""
  };
}

// Reçu d'une opération de l'historique : on relit ses lignes de vente.
async function openHistoryReceipt(record) {
  let lines = [];

  try {
    const rows = await Api.select("transaction_lines", {
      select: "*",
      transaction_id: eq(record.id),
      order: "label.asc"
    });
    lines = rows.map(row => ({
      name: row.label,
      quantity: Number(row.quantity),
      salePrice: Number(row.unit_price),
      subtotal: Number(row.subtotal)
    }));
  } catch (error) {
    console.warn("Lignes du reçu indisponibles :", error);
  }

  showReceipt(receiptFromRecord(record, lines));
}

// Reçu
function businessInfo() {
  const shop = state.shop || {};

  return {
    name: shop.name || "",
    address: shop.address || "",
    phone: shop.phone || "",
    email: shop.email || "",
    ninea: shop.ninea || "",
    rc: shop.rc || "",
    footer: shop.receipt_footer || "Merci pour votre confiance."
  };
}

function showReceipt(receipt) {
  state.lastReceipt = receipt;
  state.sheetKind = "receipt";
  $("r-whatsapp").classList.remove("hidden");

  const b = businessInfo();
  const expense = receipt.type === "Dépense";
  const credit = normalize(receipt.payment) === "credit";
  const color = expense ? "#d9381e" : "#0f5b44";
  const numero = receiptNumber(receipt);

  const status = receiptStatus(receipt).text;

  const issuer = `
    <b>${escapeHTML(b.name || "GESTI-LOCAL")}</b><br>
    ${b.address ? escapeHTML(b.address) + "<br>" : ""}
    ${b.phone ? "Tél : " + escapeHTML(b.phone) + "<br>" : ""}
    ${b.email ? escapeHTML(b.email) + "<br>" : ""}
    ${b.ninea ? "NINEA : " + escapeHTML(b.ninea) + "<br>" : ""}
    ${b.rc ? "RC : " + escapeHTML(b.rc) : ""}
  `;

  const rows = receipt.lines.map(line => `
    <tr>
      <td>${escapeHTML(line.name)}</td>
      <td class="r">${line.quantity}</td>
      <td class="r">${money(line.salePrice)}</td>
      <td class="r"><b>${money(line.subtotal)}</b></td>
    </tr>
  `).join("");

  const when = new Date(receipt.date).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
  const partyLabel = expense ? "Fournisseur" : "Client";
  const partyName = receipt.tier || (expense ? "Fournisseur divers" : "Client comptoir");

  const sheet = $("receipt-sheet");
  sheet.style.setProperty("--ic", color);
  applyReceiptFormat(true);
  sheet.innerHTML = `
    <div class="rc-head">
      <img src="${logoForReceipt()}" alt="Gesti-Local">
      <div class="rc-title"><h2>${expense ? "BON DE DÉPENSE" : "REÇU"}</h2><div>N° ${numero}</div></div>
    </div>
    <div class="rc-blocks">
      <div><h4>ÉMETTEUR</h4>${issuer}</div>
      <div>
        <h4>${expense ? "FOURNISSEUR &amp; RÈGLEMENT" : "CLIENT &amp; RÈGLEMENT"}</h4>
        ${partyLabel} : <b>${escapeHTML(partyName)}</b><br>
        ${receipt.address ? "Adresse : " + escapeHTML(receipt.address) + "<br>" : ""}
        ${receipt.phone ? "Tél : " + escapeHTML(receipt.phone) + "<br>" : ""}
        Date : ${escapeHTML(when)}<br>
        Règlement : ${escapeHTML(receipt.payment)}<br>
        Statut : <span class="rc-status ${credit ? "cr" : ""} ${expense && !credit ? "de" : ""}">${escapeHTML(status)}</span>
      </div>
    </div>
    <table>
      <thead><tr><th>DÉSIGNATION</th><th class="r">QTÉ</th><th class="r">PRIX UNITAIRE</th><th class="r">MONTANT</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="rc-bottom">
      <div class="rc-pay">
        <b style="color:${color}">MODALITÉS</b><br>
        ${receipt.account ? "Compte de trésorerie : " + escapeHTML(receipt.account) + "<br>" : ""}
        ${receipt.category ? "Catégorie comptable : " + escapeHTML(receipt.category) + "<br>" : ""}
        ${receipt.proof ? "Justificatif joint : " + escapeHTML(receipt.proof) + "<br>" : ""}
        Transaction enregistrée sur Gesti-Local.
      </div>
      <div class="rc-total"><span>${expense ? "TOTAL DÉPENSÉ" : "NET À PAYER"}</span><span>${money(receipt.amount)}</span></div>
    </div>
    <div class="rc-sign">
      <div>${expense ? "SIGNATURE DU FOURNISSEUR" : "SIGNATURE &amp; CACHET DU CLIENT"}</div>
      <div>POUR L'ÉTABLISSEMENT</div>
    </div>
    <div class="rc-foot">${escapeHTML(b.footer)}<br>Gesti-Local · Solution de gestion commerciale &amp; trésorerie</div>
  `;

  $("receipt-modal").classList.remove("hidden");
}

function closeReceipt() {
  $("receipt-modal").classList.add("hidden");
}

async function downloadPdf() {
  try {
    saveFile(await receiptPdfFile());
  } catch (error) {
    console.error(error);
    notify("Le PDF n'a pas pu être créé : " + error.message, true);
  }
}

function receiptNumber(receipt) {
  return receipt.number || `${receipt.type === "Dépense" ? "DEP" : "FAC"}-${String(receipt.id || "").slice(-6).toUpperCase()}`;
}

function whatsappText(receipt) {
  const b = businessInfo();
  const kind = receipt.type === "Dépense" ? "bon de dépense" : "reçu";
  return `${b.name || "Gesti-Local"} : ${kind} ${receiptNumber(receipt)} de ${money(receipt.amount)}. ${b.footer}`;
}


function applyReceiptFormat(selectable) {
  const ticket = selectable && state.receiptFormat === "ticket";
  $("receipt-sheet").className = "receipt" + (ticket ? " ticket" : "");
  $("fmt-box").classList.toggle("hidden", !selectable);
  document.querySelectorAll(".fmt-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.fmt === state.receiptFormat);
  });
}

function printReceipt() {
  const ticket = state.sheetKind === "receipt" && state.receiptFormat === "ticket";
  let style = document.getElementById("page-size");

  if (!style) {
    style = document.createElement("style");
    style.id = "page-size";
    document.head.appendChild(style);
  }

  style.textContent = ticket ? "@page { size: 80mm auto; margin: 3mm; }" : "@page { size: A4; margin: 12mm; }";
  window.print();
}

function receiptFileName() {
  if (state.sheetKind === "closing") return state.sheetName;
  return state.lastReceipt ? receiptNumber(state.lastReceipt) : "Recu_Gesti-Local";
}

function receiptStatus(receipt) {
  const credit = normalize(receipt.payment) === "credit";
  if (credit) return { text: "À CRÉDIT", tone: "credit" };
  if (receipt.type === "Dépense") return { text: "RÉGLÉ", tone: "dep" };

  const where = normalize(receipt.payment) === "especes" ? "CAISSE" : String(receipt.payment).toUpperCase();
  return { text: `PAYÉ (${where})`, tone: "ok" };
}

// Textes du reçu, mis en forme pour le générateur de PDF (pdf.js)
function receiptPdfData(receipt) {
  const b = businessInfo();
  const expense = receipt.type === "Dépense";
  const status = receiptStatus(receipt);
  const when = new Date(receipt.date).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
  const partyName = receipt.tier || (expense ? "Fournisseur divers" : "Client comptoir");

  return {
    title: expense ? "BON DE DÉPENSE" : "REÇU",
    numero: receiptNumber(receipt),
    accent: expense ? "#d9381e" : "#0f5b44",
    issuer: [
      { t: b.name || "GESTI-LOCAL", bold: true },
      b.address,
      b.phone && "Tél : " + b.phone,
      b.email,
      b.ninea && "NINEA : " + b.ninea,
      b.rc && "RC : " + b.rc
    ],
    partyTitle: expense ? "FOURNISSEUR & RÈGLEMENT" : "CLIENT & RÈGLEMENT",
    party: [
      [{ t: expense ? "Fournisseur : " : "Client : " }, { t: partyName, bold: true }],
      receipt.address && "Adresse : " + receipt.address,
      receipt.phone && "Tél : " + receipt.phone,
      "Date : " + when,
      "Règlement : " + receipt.payment,
      [{ t: "Statut : " }, { t: status.text, bold: true, color: GestiPdf.tones[status.tone] }]
    ],
    lines: receipt.lines.map(line => ({
      name: line.name,
      qty: String(line.quantity),
      unit: money(line.salePrice),
      total: money(line.subtotal)
    })),
    pay: [
      receipt.account && "Compte de trésorerie : " + receipt.account,
      receipt.category && "Catégorie comptable : " + receipt.category,
      receipt.proof && "Justificatif joint : " + receipt.proof,
      "Transaction enregistrée sur Gesti-Local."
    ],
    totalLabel: expense ? "TOTAL DÉPENSÉ" : "NET À PAYER",
    totalValue: money(receipt.amount),
    signLeft: expense ? "SIGNATURE DU FOURNISSEUR" : "SIGNATURE & CACHET DU CLIENT",
    signRight: "POUR L'ÉTABLISSEMENT",
    footer: [b.footer, "Gesti-Local · Solution de gestion commerciale & trésorerie"]
  };
}

// Le logo est converti en JPEG pour être placé dans le PDF.
let pdfLogo;

function jpegFrom(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 600;
        canvas.height = Math.round(600 * image.height / image.width);

        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        const binary = atob(canvas.toDataURL("image/jpeg", 0.92).split(",")[1]);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

        resolve({ bytes, width: canvas.width, height: canvas.height });
      } catch (error) {
        reject(error);
      }
    };

    image.onerror = reject;
    image.src = source;
  });
}

async function logoForPdf() {
  if (pdfLogo !== undefined) return pdfLogo;

  pdfLogo = null;
  for (const source of [LOGO_FILE, LOGO_DATA]) {
    try {
      pdfLogo = await jpegFrom(source);
      break;
    } catch (error) {
      // on essaie la source suivante
    }
  }
  return pdfLogo;
}

async function receiptPdfFile() {
  const logo = await logoForPdf();
  const bytes = state.sheetKind === "closing"
    ? GestiPdf.closing(state.closingData, logo)
    : GestiPdf.receipt(receiptPdfData(state.lastReceipt), logo, state.receiptFormat);

  return new File([bytes], `${receiptFileName()}.pdf`, { type: "application/pdf" });
}

function saveFile(file) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

// L'image est préparée dès l'ouverture du reçu, pour que le partage soit immédiat.

// Le PDF est placé dans l'espace privé de la boutique, et on obtient un lien valable 30 jours.
async function uploadReceiptLink(file) {
  const path = `${state.shop.id}/${uuid()}.pdf`;

  await Api.upload("receipts", path, file);
  return Api.sign("receipts", path, 60 * 60 * 24 * 30);
}

async function sendReceiptWhatsApp() {
  const receipt = state.lastReceipt;
  if (!receipt || state.sheetKind !== "receipt") return;

  let phone = String(receipt.phone || "").replace(/\D/g, "");
  if (!phone) {
    phone = (window.prompt("Numéro WhatsApp du destinataire (ex : 77 000 00 00) :") || "").replace(/\D/g, "");
    if (!phone) return;
  }
  if (phone.length === 9) phone = "221" + phone;

  const message = whatsappText(receipt);
  const chat = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

  // 1. Téléphone : la feuille de partage envoie le PDF directement dans WhatsApp.
  const canShareFiles = navigator.canShare && navigator.canShare({ files: [new File(["x"], "recu.pdf", { type: "application/pdf" })] });

  // 2. Sinon : la fenêtre WhatsApp s'ouvre tout de suite, puis reçoit le message avec le lien du reçu.
  const chatWindow = canShareFiles ? null : window.open("", "_blank");

  try {
    const file = await receiptPdfFile();

    if (canShareFiles) {
      await navigator.share({ files: [file], text: message });
      return;
    }

    notify("Préparation du lien du reçu...");
    const link = await uploadReceiptLink(file);
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(message + "\nVotre reçu : " + link)}`;

    if (chatWindow) chatWindow.location.href = url;
    else window.open(url, "_blank");
    return;
  } catch (error) {
    if (error && error.name === "AbortError") return;
    console.error(error);
  }

  // 3. Dernier recours : le message seul
  notify("Le reçu n'a pas pu être joint : seul le message est envoyé.", true);
  if (chatWindow) chatWindow.location.href = chat;
  else window.open(chat, "_blank");
}

// Clôture de caisse
function showClosing() {
  if (!state.shop) return;

  const b = businessInfo();
  const today = state.transactions
    .filter(record => isToday(transactionDate(record)))
    .sort((a, c) => transactionDate(a) - transactionDate(c));

  let recettes = 0, depenses = 0;
  const byMode = {};
  const pdfRows = [];

  const operations = today.map(record => {
    const type = normalize(getField(record, FIELD.transaction.type));
    const amount = transactionAmount(record);
    const mode = getField(record, FIELD.transaction.payment) || "Non précisé";
    const expense = type === "depense";

    byMode[mode] = byMode[mode] || { rec: 0, dep: 0 };
    if (type === "recette") { recettes += amount; byMode[mode].rec += amount; }
    if (expense) { depenses += amount; byMode[mode].dep += amount; }

    pdfRows.push([
      transactionDate(record).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
      getField(record, FIELD.transaction.label) || "",
      getField(record, FIELD.transaction.type) || "",
      mode,
      { t: `${expense ? "-" : "+"} ${money(amount)}`, bold: true, color: expense ? "#9c2410" : "#0b6b41" }
    ]);

    return `
      <tr>
        <td>${transactionDate(record).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</td>
        <td>${escapeHTML(getField(record, FIELD.transaction.label) || "")}</td>
        <td><span class="badge ${expense ? "badge-dep" : "badge-rec"}">${escapeHTML(getField(record, FIELD.transaction.type) || "")}</span></td>
        <td>${escapeHTML(mode)}</td>
        <td class="r ${expense ? "amt-dep" : "amt-rec"}">${expense ? "−" : "+"} ${money(amount)}</td>
      </tr>`;
  }).join("");

  const modeRows = Object.entries(byMode).map(([mode, v]) => `
    <tr><td>${escapeHTML(mode)}</td><td class="r amt-rec">${money(v.rec)}</td><td class="r amt-dep">${money(v.dep)}</td></tr>
  `).join("");

  const now = new Date();
  const dateLong = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  state.closingData = {
    dateLong,
    printedAt: now.toLocaleString("fr-FR"),
    business: [{ t: b.name || "GESTI-LOCAL", bold: true }, b.address, b.phone && "Tél : " + b.phone],
    summary: [
      [{ t: "Recettes : " }, { t: money(recettes), bold: true, color: "#0b6b41" }],
      [{ t: "Dépenses : " }, { t: money(depenses), bold: true, color: "#9c2410" }],
      [{ t: "Solde : " }, { t: money(recettes - depenses), bold: true }],
      countText(today.length)
    ],
    modes: Object.entries(byMode).map(([mode, v]) => [
      mode,
      { t: money(v.rec), bold: true, color: "#0b6b41" },
      { t: money(v.dep), bold: true, color: "#9c2410" }
    ]),
    operations: pdfRows
  };

  const sheet = $("receipt-sheet");
  sheet.style.setProperty("--ic", "#0f5b44");
  applyReceiptFormat(false);
  sheet.innerHTML = `
    <div class="rc-head">
      <img src="${logoForReceipt()}" alt="Gesti-Local">
      <div class="rc-title"><h2>CLÔTURE DE CAISSE</h2><div>${escapeHTML(dateLong)}</div></div>
    </div>
    <div class="rc-blocks">
      <div>
        <h4>COMMERCE</h4>
        <b>${escapeHTML(b.name || "GESTI-LOCAL")}</b><br>
        ${b.address ? escapeHTML(b.address) + "<br>" : ""}${b.phone ? "Tél : " + escapeHTML(b.phone) : ""}
      </div>
      <div>
        <h4>RÉSUMÉ DU JOUR</h4>
        Recettes : <b class="amt-rec">${money(recettes)}</b><br>
        Dépenses : <b class="amt-dep">${money(depenses)}</b><br>
        Solde : <b>${money(recettes - depenses)}</b><br>
        ${countText(today.length)}
      </div>
    </div>
    <table>
      <thead><tr><th>MODE DE RÈGLEMENT</th><th class="r">RECETTES</th><th class="r">DÉPENSES</th></tr></thead>
      <tbody>${modeRows || '<tr><td colspan="3" class="empty">Aucune opération aujourd\'hui.</td></tr>'}</tbody>
    </table>
    <table>
      <thead><tr><th>HEURE</th><th>LIBELLÉ</th><th>TYPE</th><th>MODE</th><th class="r">MONTANT</th></tr></thead>
      <tbody>${operations || '<tr><td colspan="5" class="empty">Aucune opération aujourd\'hui.</td></tr>'}</tbody>
    </table>
    <div class="rc-sign"><div>SIGNATURE DU COMMERÇANT</div><div>VISA / CONTRÔLE</div></div>
    <div class="rc-foot">Édité le ${now.toLocaleString("fr-FR")}<br>Gesti-Local · Solution de gestion commerciale &amp; trésorerie</div>
  `;

  state.sheetKind = "closing";
  state.sheetName = `Cloture_${now.toISOString().slice(0, 10)}`;
  $("r-whatsapp").classList.add("hidden");
  $("receipt-modal").classList.remove("hidden");
}

// Paramètres de la boutique (enregistrés dans la base, réservés au propriétaire)
const SETTINGS_FIELDS = {
  "business-name": "name",
  "business-address": "address",
  "business-phone": "phone",
  "business-email": "email",
  "business-ninea": "ninea",
  "business-rc": "rc"
};

function openSettings() {
  const owner = state.role === "owner";
  const shop = state.shop || {};

  Object.entries(SETTINGS_FIELDS).forEach(([id, column]) => {
    $(id).value = shop[column] || "";
    $(id).disabled = !owner;
  });
  $("receipt-footer").value = shop.receipt_footer || "";
  $("receipt-footer").disabled = !owner;
  $("save-settings").classList.toggle("hidden", !owner);

  $("account-email").textContent = state.user ? state.user.email : "";
  $("account-role").textContent = ROLE_LABEL[state.role] || "";
  $("settings-dialog").showModal();
}

async function saveSettings() {
  const patch = {};

  Object.entries(SETTINGS_FIELDS).forEach(([id, column]) => {
    patch[column] = $(id).value.trim() || null;
  });
  patch.receipt_footer = $("receipt-footer").value.trim() || "Merci pour votre confiance.";

  if (!patch.name) {
    notify("Le nom du commerce est obligatoire.", true);
    return;
  }

  setBusy(true);

  try {
    const rows = await Api.update("shops", { id: eq(state.shop.id) }, patch);
    if (!rows.length) throw new Error("Modification refusée.");

    state.shop = rows[0];
    $("shop-name").textContent = state.shop.name;
    $("settings-dialog").close();
    notify("Paramètres enregistrés.");
  } catch (error) {
    notify(error.message, true);
  } finally {
    setBusy(false);
  }
}

// Événements
function initializeEvents() {
  // Recette / Dépense
  document.querySelectorAll(".flux-btn").forEach(button => {
    button.addEventListener("click", () => setFlux(button.dataset.flux));
  });

  // Modes de règlement
  $("modes").addEventListener("click", event => {
    const button = event.target.closest(".mode");
    if (button) setMode(button.dataset.m);
  });

  // Catégories cliquables
  $("cat-chips").addEventListener("click", event => {
    const chip = event.target.closest(".chip");
    if (!chip) return;

    if (chip.dataset.catAction === "custom") { addCustomCategory(); return; }

    state.categoryId = chip.dataset.id;
    renderCategories();
  });

  // Produit / client : écrire ou choisir
  attachSuggest($("r-lib"), $("sugg-produit"), productItems, pickProduct);
  attachSuggest($("tiers-nom"), $("sugg-tiers"), tierItems, pickTier);
  $("tiers-nom").addEventListener("change", () => {
    const tier = findByName(state.tiers, FIELD.tier.name, $("tiers-nom").value);
    if (!tier) return;
    if (!$("c-tel").value) $("c-tel").value = getField(tier, FIELD.tier.phone) || "";
    if (!$("c-adr").value) $("c-adr").value = getField(tier, FIELD.tier.address) || "";
  });

  $("r-lib").addEventListener("input", () => {
    const product = selectedProduct();
    if (product && !$("r-pu").value) {
      const sale = number(getField(product, FIELD.product.sale));
      if (sale > 0) $("r-pu").value = sale;
      $("r-pa").value = number(getField(product, FIELD.product.purchase));
    }
    updateTotals();
  });
  $("r-lib").addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); $("r-pu").focus(); }
  });
  $("r-pu").addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); addSaleLine(); }
  });

  ["r-qte", "r-pu", "dep-montant"].forEach(id => $(id).addEventListener("input", updateTotals));

  $("q-minus").addEventListener("click", () => {
    $("r-qte").value = Math.max(1, number($("r-qte").value) - 1);
    updateTotals();
  });
  $("q-plus").addEventListener("click", () => {
    $("r-qte").value = number($("r-qte").value) + 1;
    updateTotals();
  });

  $("add-line").addEventListener("click", addSaleLine);
  $("lines").addEventListener("click", event => {
    const button = event.target.closest("[data-index]");
    if (!button) return;

    const index = Number(button.dataset.index);
    if (button.dataset.step) changeLineQuantity(index, Number(button.dataset.step));
    else removeSaleLine(index);
  });

  $("express").addEventListener("click", event => {
    const tile = event.target.closest(".xp");
    if (tile) addExpress(tile.dataset.id);
  });

  // Validation
  $("validate").addEventListener("click", () => submitOperation(false));
  $("validate-receipt").addEventListener("click", () => submitOperation(true));

  // Historique
  document.querySelectorAll(".hf").forEach(button => {
    button.addEventListener("click", () => {
      state.histFilter = button.dataset.f;
      document.querySelectorAll(".hf").forEach(b => b.classList.toggle("active", b === button));
      renderHistory();
    });
  });
  $("h-search").addEventListener("input", renderHistory);
  $("history").addEventListener("click", event => {
    const button = event.target.closest("[data-receipt]");
    if (!button) return;
    const record = state.transactions.find(r => r.id === button.dataset.receipt);
    if (record) openHistoryReceipt(record);
  });

  // Actualiser / reçu
  $("refresh").addEventListener("click", () => {
    loadData();
    if (PAGES[state.page]) PAGES[state.page]();
  });
  $("open-closing").addEventListener("click", showClosing);
  $("r-whatsapp").addEventListener("click", sendReceiptWhatsApp);
  $("print-last").addEventListener("click", () => {
    if (state.lastReceipt) showReceipt(state.lastReceipt);
  });
  $("r-print").addEventListener("click", printReceipt);
  document.querySelectorAll(".fmt-btn").forEach(button => {
    button.addEventListener("click", () => {
      state.receiptFormat = button.dataset.fmt;
      store.set("gl-receipt-format", state.receiptFormat);
      applyReceiptFormat(true);
    });
  });
  $("r-pdf").addEventListener("click", downloadPdf);
  $("r-close").addEventListener("click", closeReceipt);

  // Paramètres
  $("open-settings").addEventListener("click", openSettings);
  $("close-settings").addEventListener("click", () => $("settings-dialog").close());
  $("cancel-settings").addEventListener("click", () => $("settings-dialog").close());
  $("save-settings").addEventListener("click", saveSettings);

  window.addEventListener("offline", () => setStatus("Hors ligne", "ko"));
  window.addEventListener("online", () => loadData(true));

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeReceipt();

    // Ctrl + Entrée : valider sans reçu (caisse rapide au clavier)
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)
        && $("receipt-modal").classList.contains("hidden") && !$("settings-dialog").open) {
      event.preventDefault();
      submitOperation(false);
    }
  });
}

async function initializeApp() {
  updateClock();
  window.setInterval(updateClock, 15000);
  logoForPdf();

  const brand = $("brand-logo");
  brand.onerror = () => { brand.onerror = null; brand.src = LOGO_DATA; };
  brand.src = LOGO_FILE;
  prepareReceiptLogo();
  paintLogos();
  $("more-details").open = window.innerWidth > 920;
  initializeEvents();
  setFlux("Recette");
  renderSaleLines();

  bindPageEvents();
  bindManagementEvents();
  bindTeamEvents();
  startAuth();
}

document.addEventListener("DOMContentLoaded", initializeApp);

// Logo Gesti-Local (intégré pour le PDF et l'impression)
const LOGO_DATA = "data:image/png;base64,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";
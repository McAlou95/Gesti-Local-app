"use strict";

// Crédits clients, produits et services, clients et fournisseurs, catégories.

const SETTLE_METHOD = { cash: "especes", wave: "wave", orange_money: "orange_money", bank: "banque", other: "especes" };
const PARTY_KIND_LABEL = { client: "Client", fournisseur: "Fournisseur", les_deux: "Client et fournisseur" };

const emptyRow = (columns, text) => `<tr><td colspan="${columns}" class="empty">${escapeHTML(text)}</td></tr>`;

// ---------- Crédits clients ----------
const credits = { run: 0, debts: [], info: {}, accounts: [] };

async function loadCredits() {
  const run = ++credits.run;
  $("credits-body").innerHTML = emptyRow(4, "Chargement...");

  try {
    const shop = eq(state.shop.id);
    const [debts, parties, accounts] = await Promise.all([
      Api.select("party_balances", { select: "*", shop_id: shop, balance: "gt.0", order: "balance.desc" }),
      Api.select("parties", { select: "id,phone,address", shop_id: shop }),
      Api.select("accounts", { select: "*", shop_id: shop, active: "eq.true", order: "name.asc" })
    ]);

    if (run !== credits.run) return;

    credits.debts = debts;
    credits.accounts = accounts;
    credits.info = Object.fromEntries(parties.map(party => [party.id, party]));

    const total = debts.reduce((sum, debt) => sum + Number(debt.balance), 0);
    const biggest = debts[0];

    $("credits-cards").innerHTML = [
      statCard("cre", "Total à recevoir", money(total), "Dettes de vos clients"),
      statCard("neu", "Clients débiteurs", String(debts.length), debts.length ? "" : "Aucun crédit en cours"),
      statCard("neu", "Plus gros crédit", biggest ? money(Number(biggest.balance)) : money(0), biggest ? biggest.name : "")
    ].join("");

    $("credits-body").innerHTML = debts.length ? debts.map(debt => {
      const info = credits.info[debt.party_id] || {};
      return `
        <tr>
          <td><b>${escapeHTML(debt.name)}</b></td>
          <td class="hide-sm">${escapeHTML(info.phone || "")}</td>
          <td class="r"><b class="amt-dep">${money(Number(debt.balance))}</b></td>
          <td class="nowrap">
            <button class="mini" type="button" data-credit-detail="${debt.party_id}">Détail</button>
            <button class="mini mini-ok" type="button" data-credit-pay="${debt.party_id}">Encaisser</button>
            ${info.phone ? `<a class="mini" target="_blank" rel="noopener" href="${whatsappLink(info.phone, reminderText(debt))}">Relancer</a>` : ""}
          </td>
        </tr>`;
    }).join("") : emptyRow(4, "Aucun crédit en cours : tous vos clients sont à jour.");
  } catch (error) {
    console.error(error);
    $("credits-body").innerHTML = emptyRow(4, error.message);
  }
}

function reminderText(debt) {
  const b = businessInfo();
  return `Bonjour ${debt.name}, il vous reste ${money(Number(debt.balance))} à régler chez ${b.name || "nous"}. Merci de votre confiance.`;
}

function settleCredit(debt) {
  const accounts = credits.accounts.filter(account => account.kind !== "receivable");
  const info = credits.info[debt.party_id] || {};

  if (!accounts.length) {
    notify("Aucun compte pour recevoir le paiement.", true);
    return;
  }

  const preferred = accounts.find(account => account.kind === "cash") || accounts[0];

  openForm({
    title: `Encaisser un paiement : ${debt.name}`,
    intro: `Dette actuelle : ${money(Number(debt.balance))}`,
    fields: [
      { name: "amount", label: "Montant reçu (FCFA)", type: "number", value: Number(debt.balance), min: 1, step: "1", inputmode: "numeric", required: true },
      { name: "account", label: "Compte qui reçoit l'argent", type: "select", value: preferred.id, options: accounts.map(account => [account.id, account.name]) }
    ],
    submit: "Enregistrer le paiement",
    onSubmit: async values => {
      const amount = Number(values.amount);
      if (!(amount > 0)) throw new Error("Indiquez un montant valide.");
      if (amount > Number(debt.balance)) throw new Error("Le montant dépasse la dette du client.");

      const account = accounts.find(item => item.id === values.account);
      const payment = SETTLE_METHOD[account.kind] || "especes";

      const result = await Api.rpc("settle_credit", {
        p_shop: state.shop.id,
        p_party: debt.party_id,
        p_amount: amount,
        p_payment: payment,
        p_account: account.id,
        p_note: null,
        p_client_ref: uuid()
      });

      notify("Paiement enregistré.");
      await loadData(true);
      loadCredits();

      showReceipt({
        id: result.id,
        number: result.number,
        type: "Recette",
        label: `Encaissement crédit : ${debt.name}`,
        amount: Number(result.total),
        payment: PAYMENT_LABEL[payment],
        account: account.name,
        category: "Encaissement de créances clients",
        date: result.occurred_at,
        lines: [{ name: "Remboursement de crédit", quantity: 1, salePrice: amount, subtotal: amount }],
        tier: debt.name,
        phone: info.phone || "",
        address: info.address || ""
      });
    }
  });
}

async function showCreditDetail(partyId) {
  const debt = credits.debts.find(item => item.party_id === partyId);
  if (!debt) return;

  openModal('<p class="chart-empty">Chargement...</p>');

  try {
    const { rows } = await Api.selectPage("transactions", {
      select: "*",
      shop_id: eq(state.shop.id),
      party_id: eq(partyId),
      status: "eq.valide",
      or: "(payment_method.eq.credit,is_settlement.eq.true)",
      order: "occurred_at.desc",
      limit: 100
    });

    const info = credits.info[partyId] || {};

    openModal(`
      <h3>${escapeHTML(debt.name)}</h3>
      <p class="muted small">${[info.phone, info.address].filter(Boolean).map(escapeHTML).join(" · ") || "Coordonnées non renseignées"}</p>
      <div class="credit-total"><span>Reste à payer</span><strong>${money(Number(debt.balance))}</strong></div>
      <div class="table-wrap detail-wrap">
        <table>
          <thead><tr><th>Date</th><th>Opération</th><th class="r">Montant</th></tr></thead>
          <tbody>${rows.map(row => {
            const payment = row.is_settlement;
            return `<tr>
              <td class="nowrap">${formatDateTime(row.occurred_at)}</td>
              <td>${payment ? "Remboursement" : "Vente à crédit"}<br><small class="muted">${escapeHTML(row.label)}</small></td>
              <td class="r nowrap"><span class="${payment ? "amt-rec" : "amt-dep"}">${payment ? "−" : "+"} ${money(Number(row.total_amount))}</span></td>
            </tr>`;
          }).join("") || emptyRow(3, "Aucune opération.")}</tbody>
        </table>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-light" data-close>Fermer</button>
        ${info.phone ? `<a class="btn btn-light" target="_blank" rel="noopener" href="${whatsappLink(info.phone, reminderText(debt))}">Relancer sur WhatsApp</a>` : ""}
        <button type="button" class="btn btn-primary" data-pay>Encaisser</button>
      </div>
    `);

    $("form-body").querySelector("[data-close]").addEventListener("click", closeModal);
    $("form-body").querySelector("[data-pay]").addEventListener("click", () => { closeModal(); settleCredit(debt); });
  } catch (error) {
    closeModal();
    notify(error.message, true);
  }
}

// ---------- Produits et services ----------
const products = { rows: [], run: 0 };

async function loadProducts() {
  const run = ++products.run;
  $("products-body").innerHTML = emptyRow(7, "Chargement...");

  try {
    const rows = await Api.select("products", { select: "*", shop_id: eq(state.shop.id), order: "name.asc" });
    if (run !== products.run) return;

    products.rows = rows;
    renderProducts();
  } catch (error) {
    console.error(error);
    $("products-body").innerHTML = emptyRow(7, error.message);
  }
}

function renderProducts() {
  const query = normalize($("products-search").value);
  const list = products.rows.filter(product => normalize(product.name).includes(query));

  $("products-count").textContent = `${list.length} produit${list.length > 1 ? "s" : ""} ou service${list.length > 1 ? "s" : ""}`;

  $("products-body").innerHTML = list.length ? list.map(product => {
    const low = product.track_stock && product.low_stock_alert !== null && Number(product.stock_qty) <= Number(product.low_stock_alert);
    const stock = product.track_stock
      ? `<span class="${low ? "amt-dep" : ""}">${Number(product.stock_qty)}</span>`
      : '<span class="muted">-</span>';

    return `
      <tr class="${product.active ? "" : "row-cancelled"}">
        <td><b>${escapeHTML(product.name)}</b>${product.active ? "" : ' <span class="badge badge-pay">Archivé</span>'}
          ${product.category ? `<br><small class="muted">${escapeHTML(product.category)}</small>` : ""}</td>
        <td class="hide-sm">${product.kind === "service" ? "Service" : "Produit"}</td>
        <td class="r hide-sm">${money(Number(product.purchase_price))}</td>
        <td class="r"><b>${money(Number(product.sale_price))}</b></td>
        <td class="r hide-sm">${money(Number(product.margin_unit))}<br><small class="muted">${Number(product.margin_rate)} %</small></td>
        <td class="r">${stock}</td>
        <td class="nowrap">${canManage() ? `<button class="mini" type="button" data-product="${product.id}">Modifier</button>` : ""}</td>
      </tr>`;
  }).join("") : emptyRow(7, "Aucun produit. Ajoutez le premier avec le bouton ci-dessus.");
}

function productForm(product) {
  const editing = Boolean(product);
  const p = product || {};

  openForm({
    title: editing ? "Modifier le produit" : "Nouveau produit ou service",
    fields: [
      { name: "name", label: "Désignation", value: p.name || "", required: true },
      { name: "kind", label: "Type", type: "select", value: p.kind || "product", options: [["product", "Produit"], ["service", "Service"]] },
      { name: "category", label: "Rayon ou famille (facultatif)", value: p.category || "" },
      { name: "purchase_price", label: "Prix d'achat unitaire (FCFA)", type: "number", value: editing ? Number(p.purchase_price) : 0, min: 0, step: "1", inputmode: "numeric" },
      { name: "sale_price", label: "Prix de vente unitaire (FCFA)", type: "number", value: editing ? Number(p.sale_price) : "", min: 0, step: "1", inputmode: "numeric", required: true },
      { name: "barcode", label: "Code-barres (facultatif)", value: p.barcode || "" },
      { name: "track_stock", label: "Suivre le stock de ce produit", type: "checkbox", value: Boolean(p.track_stock) },
      { name: "stock_qty", label: "Quantité en stock", type: "number", value: Number(p.stock_qty || 0), step: "any" },
      { name: "low_stock_alert", label: "Alerte quand le stock descend à", type: "number", value: p.low_stock_alert == null ? "" : Number(p.low_stock_alert), step: "any", hint: "Laissez vide pour ne pas être alerté." },
      ...(editing ? [{ name: "active", label: "Produit actif (décochez pour l'archiver)", type: "checkbox", value: p.active }] : [])
    ],
    onSubmit: async values => {
      if (!values.name) throw new Error("La désignation est obligatoire.");

      const row = {
        name: values.name,
        kind: values.kind,
        category: values.category || null,
        purchase_price: Number(values.purchase_price) || 0,
        sale_price: Number(values.sale_price) || 0,
        barcode: values.barcode || null,
        track_stock: values.track_stock,
        stock_qty: Number(values.stock_qty) || 0,
        low_stock_alert: values.low_stock_alert === "" ? null : Number(values.low_stock_alert)
      };

      if (editing) {
        row.active = values.active;
        const rows = await Api.update("products", { id: eq(p.id) }, row);
        if (!rows.length) throw new Error("Modification refusée.");
      } else {
        await Api.insert("products", { ...row, shop_id: state.shop.id });
      }

      notify("Produit enregistré.");
      await loadData(true);
      loadProducts();
    }
  });
}

// ---------- Clients et fournisseurs ----------
const parties = { rows: [], debts: {}, run: 0 };

async function loadParties() {
  const run = ++parties.run;
  $("parties-body").innerHTML = emptyRow(5, "Chargement...");

  try {
    const shop = eq(state.shop.id);
    const [rows, balances] = await Promise.all([
      Api.select("parties", { select: "*", shop_id: shop, order: "name.asc" }),
      Api.select("party_balances", { select: "party_id,balance", shop_id: shop })
    ]);

    if (run !== parties.run) return;

    parties.rows = rows;
    parties.debts = Object.fromEntries(balances.map(item => [item.party_id, Number(item.balance)]));
    renderParties();
  } catch (error) {
    console.error(error);
    $("parties-body").innerHTML = emptyRow(5, error.message);
  }
}

function renderParties() {
  const query = normalize($("parties-search").value);
  const filter = $("parties-filter").value;

  const list = parties.rows.filter(party => {
    if (filter === "client" && party.kind === "fournisseur") return false;
    if (filter === "fournisseur" && party.kind === "client") return false;
    return normalize(`${party.name} ${party.phone || ""}`).includes(query);
  });

  $("parties-count").textContent = `${list.length} fiche${list.length > 1 ? "s" : ""}`;

  $("parties-body").innerHTML = list.length ? list.map(party => {
    const owed = parties.debts[party.id] || 0;

    return `
      <tr class="${party.active ? "" : "row-cancelled"}">
        <td><b>${escapeHTML(party.name)}</b>${party.active ? "" : ' <span class="badge badge-pay">Archivé</span>'}</td>
        <td class="hide-sm"><span class="badge badge-pay">${PARTY_KIND_LABEL[party.kind] || party.kind}</span></td>
        <td>${escapeHTML(party.phone || "")}${party.address ? `<br><small class="muted">${escapeHTML(party.address)}</small>` : ""}</td>
        <td class="r">${owed > 0 ? `<b class="amt-dep">${money(owed)}</b>` : '<span class="muted">-</span>'}</td>
        <td class="nowrap">
          ${canManage() ? `<button class="mini" type="button" data-party="${party.id}">Modifier</button>` : ""}
          ${party.phone ? `<a class="mini" target="_blank" rel="noopener" href="${whatsappLink(party.phone, "Bonjour " + party.name + ",")}">WhatsApp</a>` : ""}
        </td>
      </tr>`;
  }).join("") : emptyRow(5, "Aucune fiche.");
}

function partyForm(party) {
  const editing = Boolean(party);
  const p = party || {};

  openForm({
    title: editing ? "Modifier la fiche" : "Nouveau client ou fournisseur",
    fields: [
      { name: "name", label: "Nom", value: p.name || "", required: true },
      { name: "kind", label: "Type", type: "select", value: p.kind || "client", options: Object.entries(PARTY_KIND_LABEL) },
      { name: "phone", label: "Téléphone (WhatsApp)", type: "tel", value: p.phone || "" },
      { name: "address", label: "Adresse ou quartier", value: p.address || "" },
      ...(canManage() ? [{ name: "opening_credit", label: "Crédit existant à l'ouverture (FCFA)", type: "number", value: Number(p.opening_credit || 0), min: 0, step: "1", hint: "Dette de ce client avant l'utilisation de Gesti-Local." }] : []),
      { name: "notes", label: "Notes (facultatif)", value: p.notes || "" },
      ...(editing ? [{ name: "active", label: "Fiche active (décochez pour l'archiver)", type: "checkbox", value: p.active }] : [])
    ],
    onSubmit: async values => {
      if (!values.name) throw new Error("Le nom est obligatoire.");

      const row = {
        name: values.name,
        kind: values.kind,
        phone: values.phone || null,
        address: values.address || null,
        notes: values.notes || null
      };
      if (canManage()) row.opening_credit = Number(values.opening_credit) || 0;

      if (editing) {
        row.active = values.active;
        const rows = await Api.update("parties", { id: eq(p.id) }, row);
        if (!rows.length) throw new Error("Modification refusée.");
      } else {
        await Api.insert("parties", { ...row, shop_id: state.shop.id });
      }

      notify("Fiche enregistrée.");
      await loadData(true);
      loadParties();
    }
  });
}

// ---------- Catégories ----------
const categoryPage = { rows: [], run: 0 };

async function loadCategoriesPage() {
  const run = ++categoryPage.run;

  try {
    const rows = await Api.select("categories", { select: "*", shop_id: eq(state.shop.id), order: "name.asc" });
    if (run !== categoryPage.run) return;

    categoryPage.rows = rows;

    ["recette", "depense"].forEach(flow => {
      const list = rows.filter(row => row.flow === flow);

      $("cat-list-" + flow).innerHTML = list.length ? list.map(row => `
        <li class="${row.active ? "" : "row-cancelled"}">
          <span class="grow">${escapeHTML(row.name)}${row.active ? "" : ' <span class="badge badge-pay">Archivée</span>'}</span>
          ${canManage() ? `
            <button class="mini" type="button" data-cat-rename="${row.id}">Renommer</button>
            <button class="mini" type="button" data-cat-toggle="${row.id}">${row.active ? "Archiver" : "Réactiver"}</button>` : ""}
        </li>`).join("") : '<li class="muted">Aucune catégorie.</li>';
    });

    document.querySelectorAll("[data-add-cat]").forEach(button => button.classList.toggle("hidden", !canManage()));
  } catch (error) {
    console.error(error);
    notify(error.message, true);
  }
}

function categoryForm(flow, category) {
  const editing = Boolean(category);

  openForm({
    title: editing ? "Renommer la catégorie" : `Nouvelle catégorie de ${flow === "recette" ? "recette" : "dépense"}`,
    fields: [{ name: "name", label: "Nom", value: editing ? category.name : "", required: true }],
    onSubmit: async values => {
      if (!values.name) throw new Error("Le nom est obligatoire.");

      if (editing) {
        const rows = await Api.update("categories", { id: eq(category.id) }, { name: values.name });
        if (!rows.length) throw new Error("Modification refusée.");
      } else {
        await Api.insert("categories", { shop_id: state.shop.id, name: values.name, flow });
      }

      notify("Catégorie enregistrée.");
      await loadData(true);
      loadCategoriesPage();
    }
  });
}

async function toggleCategory(category) {
  try {
    const rows = await Api.update("categories", { id: eq(category.id) }, { active: !category.active });
    if (!rows.length) throw new Error("Modification refusée.");

    notify(category.active ? "Catégorie archivée." : "Catégorie réactivée.");
    await loadData(true);
    loadCategoriesPage();
  } catch (error) {
    notify(error.message, true);
  }
}

// ---------- Événements ----------
function bindManagementEvents() {
  // Crédits
  $("credits-body").addEventListener("click", event => {
    const detail = event.target.closest("[data-credit-detail]");
    const pay = event.target.closest("[data-credit-pay]");

    if (detail) showCreditDetail(detail.dataset.creditDetail);
    if (pay) {
      const debt = credits.debts.find(item => item.party_id === pay.dataset.creditPay);
      if (debt) settleCredit(debt);
    }
  });

  // Produits
  $("products-search").addEventListener("input", renderProducts);
  $("products-add").addEventListener("click", () => productForm(null));
  $("products-body").addEventListener("click", event => {
    const button = event.target.closest("[data-product]");
    if (button) productForm(products.rows.find(item => item.id === button.dataset.product));
  });

  // Clients et fournisseurs
  $("parties-search").addEventListener("input", renderParties);
  $("parties-filter").addEventListener("change", renderParties);
  $("parties-add").addEventListener("click", () => partyForm(null));
  $("parties-body").addEventListener("click", event => {
    const button = event.target.closest("[data-party]");
    if (button) partyForm(parties.rows.find(item => item.id === button.dataset.party));
  });

  // Catégories
  document.querySelectorAll("[data-add-cat]").forEach(button => {
    button.addEventListener("click", () => categoryForm(button.dataset.addCat, null));
  });
  $("page-categories").addEventListener("click", event => {
    const rename = event.target.closest("[data-cat-rename]");
    const toggle = event.target.closest("[data-cat-toggle]");

    if (rename) categoryForm(null, categoryPage.rows.find(item => item.id === rename.dataset.catRename));
    if (toggle) toggleCategory(categoryPage.rows.find(item => item.id === toggle.dataset.catToggle));
  });
}
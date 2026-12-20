"use strict";

const team = { run: 0, members: [] };

const formatCode = code => String(code || "").match(/.{1,4}/g)?.join("-") || "";

function appAddress() {
  return window.location.href.split("#")[0].split("?")[0];
}

function invitationText(code) {
  return `Rejoignez ${state.shop.name} sur Gesti-Local.\n` +
    `1. Ouvrez ${appAddress()}\n` +
    `2. Créez votre compte (e-mail ou numéro de téléphone).\n` +
    `3. Entrez ce code d'invitation : ${formatCode(code)}\n` +
    `Le code est valable 7 jours.`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify("Copié.");
  } catch (error) {
    window.prompt("Copiez ce texte :", text);
  }
}

async function loadTeam() {
  const run = ++team.run;
  $("team-members").innerHTML = emptyRow(4, "Chargement...");
  $("team-invitations").innerHTML = emptyRow(4, "Chargement...");

  try {
    const shop = state.shop.id;
    const [members, invitations] = await Promise.all([
      Api.rpc("list_members", { p_shop: shop }),
      Api.select("invitations", { select: "*", shop_id: eq(shop), accepted_at: "is.null", order: "created_at.desc" })
    ]);

    if (run !== team.run) return;

    team.members = members;

    $("team-members").innerHTML = members.map(member => {
      const owner = member.role === "owner";
      const actions = owner || member.is_you ? "" : `
        <button class="mini" type="button" data-member-role="${member.user_id}" data-to="${member.role === "manager" ? "cashier" : "manager"}">
          Passer ${member.role === "manager" ? "caissier" : "gérant"}</button>
        <button class="mini mini-danger" type="button" data-member-remove="${member.user_id}">Retirer</button>`;

      return `
        <tr>
          <td class="c-title"><b>${escapeHTML(displayLogin(member.login))}</b>${member.is_you ? ' <span class="badge badge-pay">Vous</span>' : ""}</td>
          <td class="c-amount"><span class="badge ${owner ? "badge-rec" : "badge-pay"}">${escapeHTML(ROLE_LABEL[member.role] || member.role)}</span></td>
          <td class="hide-sm nowrap c-date">Depuis le ${formatDay(member.joined_at.slice(0, 10))}</td>
          <td class="nowrap c-action">${actions}</td>
        </tr>`;
    }).join("") || emptyRow(4, "Aucun membre.");

    $("team-invitations").innerHTML = invitations.map(invitation => {
      const expired = new Date(invitation.expires_at) < new Date();

      return `
        <tr class="${expired ? "row-cancelled" : ""}">
          <td class="c-title"><b class="code">${formatCode(invitation.code)}</b></td>
          <td class="c-amount">${escapeHTML(ROLE_LABEL[invitation.role] || invitation.role)}</td>
          <td class="hide-sm nowrap c-date">${expired ? "Expiré" : "Expire le " + formatDay(invitation.expires_at.slice(0, 10))}</td>
          <td class="nowrap c-action">
            ${expired ? "" : `<button class="mini" type="button" data-invite-copy="${invitation.code}">Copier</button>
            <a class="mini" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(invitationText(invitation.code))}">WhatsApp</a>`}
            <button class="mini mini-danger" type="button" data-invite-delete="${invitation.id}">Supprimer</button>
          </td>
        </tr>`;
    }).join("") || emptyRow(4, "Aucune invitation en attente.");
  } catch (error) {
    console.error(error);
    $("team-members").innerHTML = emptyRow(4, error.message);
    $("team-invitations").innerHTML = emptyRow(4, "");
  }
}

async function createInvitation() {
  const button = $("team-invite");
  button.disabled = true;

  try {
    const result = await Api.rpc("create_invitation", { p_shop: state.shop.id, p_role: $("team-role").value });
    const text = invitationText(result.code);

    $("team-code-box").innerHTML = `
      <span class="muted small">Code pour un ${escapeHTML((ROLE_LABEL[result.role] || "").toLowerCase())} (valable 7 jours, à usage unique)</span>
      <strong class="code code-big">${formatCode(result.code)}</strong>
      <div class="code-actions">
        <button class="btn btn-light" type="button" data-copy-invite>Copier le message</button>
        <a class="btn btn-whatsapp" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}"><span class="wa-ico">${LOGOS.whatsapp}</span>Envoyer sur WhatsApp</a>
      </div>`;
    $("team-code-box").classList.remove("hidden");
    $("team-code-box").querySelector("[data-copy-invite]").addEventListener("click", () => copyText(text));

    loadTeam();
  } catch (error) {
    notify(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function changeMemberRole(userId, role) {
  try {
    await Api.rpc("set_member_role", { p_shop: state.shop.id, p_user: userId, p_role: role });
    notify("Rôle modifié.");
    loadTeam();
  } catch (error) {
    notify(error.message, true);
  }
}

async function removeMember(userId) {
  const member = team.members.find(item => item.user_id === userId);
  const name = member ? displayLogin(member.login) : "cette personne";

  if (!window.confirm(`Retirer ${name} de la boutique ? Elle ne pourra plus se connecter à vos données.`)) return;

  try {
    await Api.rpc("remove_member", { p_shop: state.shop.id, p_user: userId });
    notify("Membre retiré.");
    loadTeam();
  } catch (error) {
    notify(error.message, true);
  }
}

async function deleteInvitation(id) {
  try {
    await Api.remove("invitations", { id: eq(id) });
    notify("Invitation supprimée.");
    loadTeam();
  } catch (error) {
    notify(error.message, true);
  }
}

function bindTeamEvents() {
  $("team-invite").addEventListener("click", createInvitation);

  $("page-equipe").addEventListener("click", event => {
    const role = event.target.closest("[data-member-role]");
    const remove = event.target.closest("[data-member-remove]");
    const copy = event.target.closest("[data-invite-copy]");
    const del = event.target.closest("[data-invite-delete]");

    if (role) changeMemberRole(role.dataset.memberRole, role.dataset.to);
    if (remove) removeMember(remove.dataset.memberRemove);
    if (copy) copyText(invitationText(copy.dataset.inviteCopy));
    if (del) deleteInvitation(del.dataset.inviteDelete);
  });
}
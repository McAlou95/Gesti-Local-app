"use strict";

// Connexion, création de compte et création de la boutique

let authBound = false;

// ---------- Identifiant : e-mail ou numéro de téléphone ----------
const PHONE_DOMAIN = ((window.GESTI_CONFIG || {}).phoneDomain || "gesti-local.app").toLowerCase();

// Retourne l'identifiant de connexion, ou une chaîne vide s'il n'est pas valide.
// Un numéro devient 22177xxxxxxx@domaine : même chose pour s'inscrire et se connecter.
function loginId(value) {
  const text = String(value || "").trim();

  if (text.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text.toLowerCase() : "";

  let digits = text.replace(/\D/g, "");
  if (digits.length === 9) digits = "221" + digits;
  return digits.length >= 11 && digits.length <= 15 ? `${digits}@${PHONE_DOMAIN}` : "";
}

const isPhoneLogin = login => String(login || "").toLowerCase().endsWith("@" + PHONE_DOMAIN);

// Affiche un numéro lisible à la place de l'identifiant technique
function displayLogin(login) {
  if (!isPhoneLogin(login)) return login || "";

  const digits = login.split("@")[0];
  const local = digits.startsWith("221") ? digits.slice(3) : digits;
  const spaced = local.length === 9 ? local.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, "$1 $2 $3 $4") : local;
  return (digits.startsWith("221") ? "+221 " : "+") + spaced;
}

function showAuth(pane, message, ok = false) {
  $("auth").classList.remove("hidden");
  document.querySelectorAll(".auth-pane").forEach(el => {
    el.classList.toggle("active", el.dataset.pane === pane);
  });
  setAuthMessage(message, ok);

  const first = document.querySelector(`.auth-pane[data-pane="${pane}"] input`);
  if (first) first.focus();
}

function hideAuth() {
  $("auth").classList.add("hidden");
}

function setAuthMessage(text, ok = false) {
  const box = $("auth-message");
  box.textContent = text || "";
  box.classList.toggle("hidden", !text);
  box.classList.toggle("ok", Boolean(ok));
}

function lockForm(form, locked) {
  form.querySelectorAll("button[type=submit]").forEach(button => { button.disabled = locked; });
}

// Une boutique est chargée : on lance la caisse
async function enterApp(session) {
  try {
    const rows = await Api.select("shop_members", {
      select: "role,shops(*)",
      user_id: eq(session.user.id)
    });
    const memberships = rows.filter(row => row.shops);

    state.user = session.user;

    if (!memberships.length) {
      showAuth("shop");
      return;
    }

    const saved = store.get("gl-shop");
    const chosen = memberships.find(m => m.shops.id === saved) || memberships[0];

    state.shop = chosen.shops;
    state.role = chosen.role;
    store.set("gl-shop", state.shop.id);
    $("shop-name").textContent = state.shop.name;

    hideAuth();
    await loadData(true);
    startShell();
  } catch (error) {
    console.error(error);
    showAuth("login", error.message);
  }
}

async function startAuth() {
  bindAuthEvents();

  if (!Api.configured()) {
    showAuth("config");
    return;
  }

  const session = await Api.getSession();
  if (session) {
    await enterApp(session);
    return;
  }

  showAuth("login");
}

function bindAuthEvents() {
  if (authBound) return;
  authBound = true;

  document.querySelectorAll("[data-go]").forEach(button => {
    button.addEventListener("click", () => showAuth(button.dataset.go));
  });

  document.querySelectorAll("[data-logout]").forEach(button => {
    button.addEventListener("click", async () => {
      await Api.signOut();
      window.location.reload();
    });
  });

  $("form-login").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    lockForm(form, true);
    setAuthMessage("");

    try {
      const login = loginId($("login-email").value);
      if (!login) throw new Error("Entrez une adresse e-mail ou un numéro de téléphone valide.");

      const session = await Api.signIn(login, $("login-password").value);
      await enterApp(session);
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      lockForm(form, false);
    }
  });

  $("form-signup").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const password = $("signup-password").value;
    const login = loginId($("signup-email").value);

    if (!login) {
      setAuthMessage("Entrez une adresse e-mail ou un numéro de téléphone valide.");
      return;
    }
    if (password.length < 8) {
      setAuthMessage("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (password !== $("signup-password2").value) {
      setAuthMessage("Les deux mots de passe ne sont pas identiques.");
      return;
    }

    lockForm(form, true);
    setAuthMessage("");

    try {
      const result = await Api.signUp(login, password);

      if (result.session) {
        await enterApp(result.session);
      } else if (isPhoneLogin(login)) {
        setAuthMessage("Ce compte demande une confirmation par e-mail. Utilisez une adresse e-mail, ou demandez à l'administrateur de désactiver la confirmation.");
      } else {
        $("login-email").value = $("signup-email").value.trim();
        showAuth("login", "Compte créé. Un e-mail de confirmation vous a été envoyé : cliquez sur le lien qu'il contient, puis connectez-vous.", true);
      }
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      lockForm(form, false);
    }
  });

  $("form-reset").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    lockForm(form, true);

    try {
      const login = loginId($("reset-email").value);
      if (!login) throw new Error("Entrez l'adresse e-mail de votre compte.");
      if (isPhoneLogin(login)) {
        throw new Error("Un compte créé avec un numéro n'a pas d'e-mail de récupération. Demandez au propriétaire de la boutique de vous aider.");
      }

      await Api.resetPassword(login);
      showAuth("login", "Si un compte existe avec cet e-mail, un message de réinitialisation vient d'être envoyé.", true);
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      lockForm(form, false);
    }
  });

  $("form-shop").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = $("shop-new-name").value.trim();

    if (!name) {
      setAuthMessage("Indiquez le nom de votre commerce.");
      return;
    }

    lockForm(form, true);
    setAuthMessage("");

    try {
      await Api.rpc("create_shop", {
        p_name: name,
        p_phone: $("shop-new-phone").value.trim() || null,
        p_address: $("shop-new-address").value.trim() || null
      });
      await enterApp(Api.session());
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      lockForm(form, false);
    }
  });

  $("form-join").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    lockForm(form, true);
    setAuthMessage("");

    try {
      const shopId = await Api.rpc("accept_invitation", { p_code: $("join-code").value });

      if (!shopId) {
        setAuthMessage("Code invalide, expiré ou déjà utilisé. Demandez un nouveau code au propriétaire.");
        return;
      }

      store.set("gl-shop", shopId);
      await enterApp(Api.session());
    } catch (error) {
      setAuthMessage(error.message);
    } finally {
      lockForm(form, false);
    }
  });

  document.querySelectorAll("[data-toggle-password]").forEach(button => {
    button.addEventListener("click", () => {
      const input = $(button.dataset.togglePassword);
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      button.textContent = hidden ? "Masquer" : "Voir";
    });
  });

  $("btn-change-password").addEventListener("click", async () => {
    const password = $("new-password").value;

    if (password.length < 8) {
      notify("Le nouveau mot de passe doit contenir au moins 8 caractères.", true);
      return;
    }

    try {
      await Api.updateUser({ password });
      $("new-password").value = "";
      notify("Mot de passe modifié.");
    } catch (error) {
      notify(error.message, true);
    }
  });

  $("btn-logout").addEventListener("click", async () => {
    await Api.signOut();
    window.location.reload();
  });

  window.addEventListener("gl-auth-expired", () => {
    showAuth("login", "Votre session a expiré. Reconnectez-vous.");
  });
}
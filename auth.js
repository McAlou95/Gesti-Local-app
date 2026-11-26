"use strict";

// Connexion, création de compte et création de la boutique

let authBound = false;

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
      const session = await Api.signIn($("login-email").value.trim(), $("login-password").value);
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
      const result = await Api.signUp($("signup-email").value.trim(), password);

      if (result.session) {
        await enterApp(result.session);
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
      await Api.resetPassword($("reset-email").value.trim());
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

  $("btn-logout").addEventListener("click", async () => {
    await Api.signOut();
    window.location.reload();
  });

  window.addEventListener("gl-auth-expired", () => {
    showAuth("login", "Votre session a expiré. Reconnectez-vous.");
  });
}
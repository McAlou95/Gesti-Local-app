"use strict";

// Accès à la base de données Supabase, sans bibliothèque externe.
// Connexion par e-mail et mot de passe, lecture et écriture des tables,
// appel des fonctions de la base et envoi de fichiers.

const Api = (() => {
  const config = window.GESTI_CONFIG || {};
  const base = String(config.supabaseUrl || "").replace(/\/+$/, "");
  const apiKey = String(config.supabaseKey || "");
  const SESSION_KEY = "gl-session";
  const JSON_HEADERS = { "Content-Type": "application/json" };

  let session = readSession();
  let refreshing = null;

  function readSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; }
    catch (error) { return null; }
  }

  function saveSession(next) {
    session = next;
    try {
      if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      else localStorage.removeItem(SESSION_KEY);
    } catch (error) {
      // le stockage du navigateur peut être indisponible : la session reste en mémoire
    }
  }

  function configured() {
    return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base) && apiKey.length > 20;
  }

  // Messages d'erreur compréhensibles
  const MESSAGES = [
    [/invalid login credentials/i, "E-mail ou mot de passe incorrect."],
    [/email not confirmed/i, "Confirmez d'abord votre adresse e-mail (lien reçu par e-mail)."],
    [/user already registered/i, "Un compte existe déjà avec cet e-mail."],
    [/password should be at least/i, "Le mot de passe est trop court."],
    [/unable to validate email|invalid format/i, "Cette adresse e-mail n'est pas valide."],
    [/duplicate key|already exists/i, "Cet élément existe déjà."],
    [/rate limit|too many requests/i, "Trop de tentatives. Patientez quelques minutes."],
    [/failed to fetch|networkerror|load failed/i, "Pas de connexion internet."],
    [/jwt expired|invalid jwt/i, "Votre session a expiré. Reconnectez-vous."]
  ];

  function friendly(message) {
    const text = String(message || "");
    for (const [pattern, reply] of MESSAGES) {
      if (pattern.test(text)) return reply;
    }
    return text || "Une erreur est survenue.";
  }

  async function toError(response) {
    let data = {};
    try { data = await response.json(); } catch (error) { data = {}; }

    const message = data.message || data.msg || data.error_description || data.error || response.statusText;
    const error = new Error(friendly(message));
    error.status = response.status;
    error.code = data.code || data.error_code;
    return error;
  }

  function normalizeSession(data) {
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
      user: data.user
    };
  }

  async function send(path, { method = "GET", body, headers = {}, auth = true } = {}) {
    const all = { apikey: apiKey, ...headers };
    if (auth && session) all.Authorization = "Bearer " + session.access_token;

    try {
      return await fetch(base + path, { method, headers: all, body });
    } catch (error) {
      throw new Error(friendly(error.message || "Failed to fetch"));
    }
  }

  async function refresh() {
    if (!session || !session.refresh_token) return false;

    if (!refreshing) {
      refreshing = (async () => {
        const response = await send("/auth/v1/token?grant_type=refresh_token", {
          method: "POST",
          auth: false,
          headers: JSON_HEADERS,
          body: JSON.stringify({ refresh_token: session.refresh_token })
        });

        if (!response.ok) {
          saveSession(null);
          window.dispatchEvent(new Event("gl-auth-expired"));
          return false;
        }

        saveSession(normalizeSession(await response.json()));
        return true;
      })().finally(() => { refreshing = null; });
    }

    return refreshing;
  }

  async function ensureFresh() {
    if (session && session.expires_at - Date.now() / 1000 < 60) await refresh();
  }

  async function request(path, options = {}) {
    await ensureFresh();
    let response = await send(path, options);

    if (response.status === 401 && session && options.auth !== false) {
      if (await refresh()) response = await send(path, options);
    }

    if (!response.ok) throw await toError(response);
    if (response.status === 204) return null;

    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  // ---------- Compte ----------
  async function signIn(email, password) {
    const response = await send("/auth/v1/token?grant_type=password", {
      method: "POST",
      auth: false,
      headers: JSON_HEADERS,
      body: JSON.stringify({ email, password })
    });
    if (!response.ok) throw await toError(response);

    saveSession(normalizeSession(await response.json()));
    return session;
  }

  async function signUp(email, password) {
    const response = await send("/auth/v1/signup", {
      method: "POST",
      auth: false,
      headers: JSON_HEADERS,
      body: JSON.stringify({ email, password })
    });
    if (!response.ok) throw await toError(response);

    const data = await response.json();
    if (data.access_token) {
      saveSession(normalizeSession(data));
      return { session, needsConfirmation: false };
    }
    return { session: null, needsConfirmation: true };
  }

  async function resetPassword(email) {
    const response = await send("/auth/v1/recover", {
      method: "POST",
      auth: false,
      headers: JSON_HEADERS,
      body: JSON.stringify({ email })
    });
    if (!response.ok) throw await toError(response);
  }

  async function signOut() {
    try {
      if (session) await send("/auth/v1/logout", { method: "POST", headers: JSON_HEADERS });
    } catch (error) {
      // la déconnexion locale suffit
    }
    saveSession(null);
  }

  async function getSession() {
    try {
      await ensureFresh();
    } catch (error) {
      // hors ligne : on garde la session en mémoire
    }
    return session;
  }

  // ---------- Données ----------
  const query = params => Object.entries(params || {})
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");

  const select = (table, params) => request(`/rest/v1/${table}?${query(params)}`);

  const rpc = (name, args) => request(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(args || {})
  });

  // Lecture d'une page de résultats, avec le nombre total de lignes
  async function selectPage(table, params) {
    await ensureFresh();

    const path = `/rest/v1/${table}?${query(params)}`;
    const options = { headers: { Prefer: "count=exact" } };
    let response = await send(path, options);

    if (response.status === 401 && session) {
      if (await refresh()) response = await send(path, options);
    }
    if (!response.ok) throw await toError(response);

    const total = Number((response.headers.get("content-range") || "").split("/")[1]);
    const text = await response.text();

    return { rows: text ? JSON.parse(text) : [], total: Number.isFinite(total) ? total : null };
  }

  async function insert(table, row) {
    const rows = await request(`/rest/v1/${table}`, {
      method: "POST",
      headers: { ...JSON_HEADERS, Prefer: "return=representation" },
      body: JSON.stringify(row)
    });
    return rows[0];
  }

  const update = (table, filters, patch) => request(`/rest/v1/${table}?${query(filters)}`, {
    method: "PATCH",
    headers: { ...JSON_HEADERS, Prefer: "return=representation" },
    body: JSON.stringify(patch)
  });

  const remove = (table, filters) => request(`/rest/v1/${table}?${query(filters)}`, {
    method: "DELETE",
    headers: { Prefer: "return=representation" }
  });

  // Changer le mot de passe (ou d'autres informations) de la personne connectée
  const updateUser = attributes => request("/auth/v1/user", {
    method: "PUT",
    headers: JSON_HEADERS,
    body: JSON.stringify(attributes)
  });

  // Lien temporaire vers un fichier privé (durée en secondes)
  async function sign(bucket, path, expiresIn) {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const data = await request(`/storage/v1/object/sign/${bucket}/${encoded}`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ expiresIn })
    });
    return base + "/storage/v1" + data.signedURL;
  }

  async function upload(bucket, path, blob) {
    await ensureFresh();
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const response = await send(`/storage/v1/object/${bucket}/${encoded}`, {
      method: "POST",
      headers: { "Content-Type": blob.type || "application/octet-stream", "x-upsert": "false" },
      body: blob
    });
    if (!response.ok) throw await toError(response);
  }

  return {
    configured,
    signIn,
    signUp,
    resetPassword,
    signOut,
    getSession,
    session: () => session,
    select,
    selectPage,
    rpc,
    insert,
    update,
    remove,
    updateUser,
    sign,
    upload
  };
})();
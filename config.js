// Connexion à votre projet Supabase.
//
// Où trouver ces deux valeurs : Supabase > Project Settings > API.
//   supabaseUrl : l'URL du projet (https://xxxxxxxx.supabase.co)
//   supabaseKey : la clé PUBLIQUE (« anon » ou « publishable »)
//
// Ces deux valeurs sont publiques par conception : la sécurité repose sur les règles
// de la base de données, pas sur le secret de ces valeurs.
//
// NE METTEZ JAMAIS ICI la clé « service_role » ou « secret » : elle donne tous les droits.

window.GESTI_CONFIG = {
supabaseUrl: "https://vufupyajivjhstzxcjbs.supabase.co",
  supabaseKey: "sb_publishable_dwbM5v6edTzU_bGYd7l-og_FFetjoN_",

  // Connexion par numéro de téléphone : le numéro devient un identifiant de la forme
  // 22177xxxxxxx@<phoneDomain>. Aucun e-mail n'est envoyé à cette adresse.
  // Si Supabase refuse ce domaine, remplacez-le par un domaine qui vous appartient.
  phoneDomain: "gesti-local.vercel.app"
};

























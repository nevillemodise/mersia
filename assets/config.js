/* merSIA front-end configuration. No secrets here: the anon/public key is safe to expose, the service key never goes in the front end. */
window.MERSIA_CONFIG = {
  mode: "mock",            // "mock" = data stays in the browser. Switch to "live" when the backend exists.
  apiBase: "",             // e.g. "https://<project>.supabase.co" or the Wits API URL
  publicKey: ""            // public/anon key only
};

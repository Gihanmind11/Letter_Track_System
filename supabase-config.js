// Public browser configuration.
//
// DISABLED ON PURPOSE (password sign-in was failing).
// With these two values filled in, the page sends every sign-in to the remote
// Supabase Edge Function. That function is not deployed for this project, so it
// answers 404 NOT_FOUND and login always fails with "Sign-in failed. Try again"
// even though the accounts and their passwords are intact on the office server.
//
// Empty values make the page use the local office server (see SUPABASE_SETUP.md),
// which is the working backend for this installation. The original values are
// saved in supabase-config.js.bak-*.
//
// To move to Supabase later: deploy the function (`supabase functions deploy app`),
// import the office data, then restore the two values below.
window.LT_SUPABASE = {
  functionUrl: "",
  anonKey: ""
};

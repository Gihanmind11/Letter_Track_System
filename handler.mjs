// DEPRECATED DUPLICATE — this file is not used by the app.
//
// office-server.mjs and functions/index.ts both import ./functions/handler.mjs.
// This old root-level copy drifted from the live handler and still contained the
// predictable Admin<N>@2026 reset password. It is now a shim so it cannot drift
// again or mislead anyone into editing the wrong file.
export * from './functions/handler.mjs';

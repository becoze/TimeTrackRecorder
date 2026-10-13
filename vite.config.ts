import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tauriConf from "./src-tauri/tauri.conf.json";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// The CSP lives once, in tauri.conf.json. Tauri applies it to release builds only; the dev
// server sends the same header so `tauri dev` (and the parity capture) run under it too (V3.3 T34).
const csp = Object.entries(tauriConf.app.security.csp)
  .map(([directive, sources]) => `${directive} ${sources}`)
  .join("; ");

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [vue()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    headers: { "Content-Security-Policy": csp },
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));

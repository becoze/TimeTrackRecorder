// Every test file runs DB code against in-memory SQLite instead of the Tauri plugin.
import { vi } from "vitest";

vi.mock("@tauri-apps/plugin-sql", () => import("./support/sqlPlugin"));
vi.mock("@tauri-apps/api/core", () => import("./support/tauriCore"));
vi.mock("@tauri-apps/api/path", () => ({
  appConfigDir: async () => "C:/test-app-config",
  join: async (...parts: string[]) => parts.join("/"),
}));

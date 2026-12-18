import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import mkcert from "vite-plugin-mkcert";
import chatHandler from "./api/chat.js";

const useHttps = globalThis.process?.env?.VITE_HTTPS === "true";

function campusIqApiPlugin() {
  return {
    name: "campusiq-api-middleware",
    configureServer(server) {
      const env = loadEnv(
        server.config.mode,
        globalThis.process?.cwd?.() || ".",
        ""
      );
      if (globalThis.process?.env) {
        for (const [key, val] of Object.entries(env)) {
          if (!(key in globalThis.process.env)) {
            globalThis.process.env[key] = val;
          }
        }
      }

      server.middlewares.use("/api/chat", (req, res, next) => {
        if (req.url && req.url !== "/") {
          return next();
        }
        return chatHandler(req, res);
      });
    },
  };
}

export default defineConfig({
  plugins: useHttps
    ? [react(), mkcert(), campusIqApiPlugin()]
    : [react(), campusIqApiPlugin()],
});

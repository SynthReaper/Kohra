import { defineConfig } from "vite";
export default defineConfig({
  // Served from "/" locally and by FastAPI. The GitHub Pages workflow builds with --base=/Kohra/.
  server: { proxy: { "/api": "http://127.0.0.1:8765" } },
  build: {
    rollupOptions: {
      // "/" is the scroll story (landing page); "/console/" is the dispatcher console.
      input: { main: "index.html", console: "console/index.html" },
    },
  },
});

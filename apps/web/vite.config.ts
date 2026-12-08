import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// /api/* is forwarded to the Express API by src/routes/api/[...path]/+server.ts (see API_URL).
export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  build: {
    rollupOptions: {
      maxParallelFileOps: 2,
    },
  },
});

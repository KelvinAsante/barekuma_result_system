import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replaceAll("\\", "/");
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom)\//.test(normalizedId)) {
            return "react-vendor";
          }
          if (normalizedId.includes("/node_modules/@supabase/")) {
            return "supabase-vendor";
          }
          if (normalizedId.includes("/node_modules/lucide-react/")) {
            return "icons-vendor";
          }
        },
      },
    },
  },
});

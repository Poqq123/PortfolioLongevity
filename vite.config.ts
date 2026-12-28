import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build:{rollupOptions:{output:{manualChunks(id){
    if(id.includes("/pdf-lib/")||id.includes("/@pdf-lib/")||id.includes("/pako/"))return "pdf";
  }}}},
  test: {
    globals: true,
    environment: "node"
  }
});

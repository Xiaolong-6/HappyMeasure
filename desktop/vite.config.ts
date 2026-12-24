import { defineConfig } from "vite";

// Bundle the framework separately. No dynamic imports are needed when
// the operator stops a run or saves the charts already on screen.
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom/client", "react/jsx-runtime"],
        },
      },
    },
  },
});

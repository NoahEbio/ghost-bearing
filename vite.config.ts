import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    {
      name: "ghost-bearing-server-marker",
      apply: "serve",
      transformIndexHtml(html) {
        return html.replace(
          "</head>",
          '    <meta name="ghost-bearing-server" content="node" />\n  </head>',
        );
      },
    },
  ],
  appType: "spa",
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});

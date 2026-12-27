import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";

function inlineCssAndPrecompress(): Plugin {
  return {
    name: "inline-css-and-precompress",
    apply: "build",
    closeBundle() {
      const distDir = path.resolve(__dirname, "dist");
      const files = fs.readdirSync(distDir);
      const jsFile = files.find((f) => f.endsWith(".js"));
      const cssFile = files.find((f) => f.endsWith(".css"));
      if (!jsFile) {
        throw new Error("Expected emitted JS bundle in dist/");
      }

      const indexPath = path.join(distDir, "index.html");
      let html = fs.readFileSync(indexPath, "utf8");

      if (cssFile) {
        const cssPath = path.join(distDir, cssFile);
        const css = fs.readFileSync(cssPath, "utf8").trim();
        html = html.replace(
          /<link\b[^>]*rel="stylesheet"[^>]*>/i,
          `<style>${css}</style>`,
        );
        fs.unlinkSync(cssPath);
      }

      if (!html.includes('rel="modulepreload"')) {
        html = html.replace(
          "</head>",
          `<link rel="modulepreload" href="/${jsFile}"></head>`,
        );
      }
      if (!html.includes("<!--__BOOT__-->")) {
        html = html.replace(
          /<script\b/,
          "<!--__BOOT__--><script",
        );
      }

      // Trim inter-tag whitespace in the outer shell for fewer wire bytes.
      html = html.replace(/>\s+</g, "><").trim();
      fs.writeFileSync(indexPath, html, "utf8");

      const anonHtml = html.replace(
        "<!--__BOOT__-->",
        '<script type="application/json" id="__boot">{"user":null,"todos":[]}</script>',
      );
      const anonBuf = Buffer.from(anonHtml, "utf8");
      const anonBr = zlib.brotliCompressSync(anonBuf, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: anonBuf.length,
        },
      });
      const anonGz = zlib.gzipSync(anonBuf, { level: 9 });
      fs.writeFileSync(path.join(distDir, "index.anon.html.br"), anonBr);
      fs.writeFileSync(path.join(distDir, "index.anon.html.gz"), anonGz);

      const jsPath = path.join(distDir, jsFile);
      const jsBuf = fs.readFileSync(jsPath);
      const brBuf = zlib.brotliCompressSync(jsBuf, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: jsBuf.length,
        },
      });
      const gzBuf = zlib.gzipSync(jsBuf, { level: 9 });
      fs.writeFileSync(`${jsPath}.br`, brBuf);
      fs.writeFileSync(`${jsPath}.gz`, gzBuf);

      const digest = crypto
        .createHash("sha256")
        .update(jsBuf)
        .digest("hex")
        .slice(0, 12);

      fs.writeFileSync(
        path.join(distDir, "manifest.json"),
        JSON.stringify({ js_file: jsFile, etag: `"${digest}"` }),
        "utf8",
      );
    },
  };
}

export default defineConfig({
  plugins: [solid(), inlineCssAndPrecompress()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    target: "es2022",
    cssCodeSplit: false,
    assetsDir: "",
    minify: "esbuild",
    rollupOptions: {
      output: {
        entryFileNames: "app.[hash].js",
        chunkFileNames: "chunk.[hash].js",
        assetFileNames: "app.[hash].[ext]",
        inlineDynamicImports: true,
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: false,
      },
      "/rpc": {
        target: "http://localhost:3000",
        changeOrigin: false,
      },
      "/events": {
        target: "http://localhost:3000",
        changeOrigin: false,
      },
    },
  },
});

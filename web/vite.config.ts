import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";

function writeCompressed(filePath: string, buf: Buffer) {
  const br = zlib.brotliCompressSync(buf, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
    },
  });
  fs.writeFileSync(`${filePath}.br`, br);
  fs.writeFileSync(`${filePath}.gz`, zlib.gzipSync(buf, { level: 9 }));
}

function inlineCssAndPrecompress(): Plugin {
  return {
    name: "inline-css-and-precompress",
    apply: "build",
    closeBundle() {
      const distDir = path.resolve(__dirname, "dist");
      const files = fs.readdirSync(distDir);
      const jsFile = files.find((f) => f.endsWith(".js"));
      const cssFile = files.find((f) => f.endsWith(".css"));
      if (!jsFile) throw new Error("Expected emitted JS bundle in dist/");

      const indexPath = path.join(distDir, "index.html");
      let html = fs.readFileSync(indexPath, "utf8");

      if (cssFile) {
        const cssPath = path.join(distDir, cssFile);
        const css = fs.readFileSync(cssPath, "utf8").trim();
        html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/i, `<style>${css}</style>`);
        fs.unlinkSync(cssPath);
      }

      if (!html.includes('rel="modulepreload"')) {
        html = html.replace("</head>", `<link rel="modulepreload" href="/${jsFile}"></head>`);
      }

      html = html.replace(/>\s+</g, "><").trim();
      fs.writeFileSync(indexPath, html, "utf8");

      const anonHtml = html.replace(
        "<!--__BOOT__-->",
        '<script type="application/json" id="__boot">{"user":null,"todos":[]}</script>',
      );
      writeCompressed(path.join(distDir, "index.anon.html"), Buffer.from(anonHtml, "utf8"));
      const bootIdx = html.indexOf("<!--__BOOT__-->");
      const prefixHtml = `${html.slice(0, bootIdx)}<script type="application/json" id="__boot">`;
      fs.writeFileSync(
        path.join(distDir, "index.prefix.html.gz"),
        zlib.gzipSync(Buffer.from(prefixHtml, "utf8"), { level: 9 }),
      );

      const jsPath = path.join(distDir, jsFile);
      const jsBuf = fs.readFileSync(jsPath);
      writeCompressed(jsPath, jsBuf);

      const etag = `"${crypto.createHash("sha256").update(jsBuf).digest("hex").slice(0, 12)}"`;
      fs.writeFileSync(path.join(distDir, "manifest.json"), JSON.stringify({ js_file: jsFile, etag }), "utf8");
    },
  };
}

export default defineConfig({
  plugins: [solid(), inlineCssAndPrecompress()],
  esbuild: { legalComments: "none" },
  build: {
    target: "es2022",
    cssCodeSplit: false,
    assetsDir: "",
    minify: "esbuild",
    rollupOptions: {
      output: {
        entryFileNames: "app.[hash].js",
        inlineDynamicImports: true,
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
      "/rpc": "http://localhost:3000",
      "/events": "http://localhost:3000",
    },
  },
});

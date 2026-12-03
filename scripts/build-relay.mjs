import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Bundles the relay (TypeScript, workspace sources) into services/relay/dist for plain Node. */
export async function buildRelay() {
  await build({
    root,
    configFile: false,
    logLevel: "warn",
    ssr: { noExternal: [/^@motionflow\//, "zod"] },
    build: {
      ssr: true,
      outDir: "services/relay/dist",
      emptyOutDir: true,
      target: "node20",
      minify: false,
      rollupOptions: {
        // Absolute paths, so the build works from any folder, not only the repo root.
        input: {
          main: join(root, "services/relay/src/main.ts"),
          config: join(root, "services/relay/src/config.ts"),
        },
        output: { format: "es", entryFileNames: "[name].js", chunkFileNames: "chunks/[name]-[hash].js" },
      },
    },
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  buildRelay().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

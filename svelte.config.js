import adapterAuto from "@sveltejs/adapter-auto";
import adapterNode from "@sveltejs/adapter-node";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

// The Docker image builds a standalone Node server (SVELTE_ADAPTER=node); other builds keep adapter-auto.
const adapter = process.env.SVELTE_ADAPTER === "node" ? adapterNode : adapterAuto;

/** @type {import('@sveltejs/kit').Config} */
const config = {
  // Consult https://svelte.dev/docs/kit/integrations
  // for more information about preprocessors
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter(),
    alias: {
      $assets: "src/assets",
    },
  },
};

export default config;

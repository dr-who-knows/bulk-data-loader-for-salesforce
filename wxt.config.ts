import { defineConfig } from "wxt";

// Production only: the dev server needs to load code from localhost.
const csp = [
  "default-src 'self'",
  "connect-src https://*.salesforce.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: ({ mode }) => ({
    name: "Pelican Data Loader for Salesforce",
    short_name: "Pelican",
    description:
      "Load, delete and export Salesforce data from CSV files with Bulk API 2.0, using your browser login.",
    permissions: ["cookies", "activeTab"],
    host_permissions: ["https://*.salesforce.com/*"],
    incognito: "split",
    // For the Download menu, which Chrome positions by its button from this version.
    minimum_chrome_version: "133",
    action: {
      default_title: "Open Pelican Data Loader",
      default_icon: { 16: "icon/16.png", 32: "icon/32.png" },
    },
    ...(mode === "production" && { content_security_policy: { extension_pages: csp } }),
  }),
});

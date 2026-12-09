import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { toApiHost } from "../src/connection/host";

export default defineBackground(() => {
  browser.action.onClicked.addListener((tab) => {
    // activeTab makes the URL readable for the tab the user clicked on.
    const host = tab.url ? toApiHost(tab.url) : null;
    const query = host ? `?host=${host}` : "";
    void browser.tabs.create({
      url: browser.runtime.getURL("/app.html") + query,
      index: tab.index + 1,
    });
  });
});

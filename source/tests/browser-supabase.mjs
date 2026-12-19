import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";

const appPort = 43168;
const apiPort = 43169;
const chrome = process.env.CHROME_PATH || [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((candidate) => fs.existsSync(candidate));
if (!chrome) throw new Error("Set CHROME_PATH to a Chrome or Chromium executable.");

function build(withConfig) {
  const env = { ...process.env, NEXT_PUBLIC_BASE_PATH: "" };
  env.NEXT_PUBLIC_SUPABASE_URL = "";
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "";
  if (withConfig) {
    env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${apiPort}`;
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  }
  const result = spawnSync("npm", ["run", "build"], { stdio: "inherit", env });
  if (result.status !== 0) throw new Error("Test build failed.");
}

const accounts = new Map();
const tokens = new Map();
const workspaces = new Map();
let searchRequests = 0;
const logoutScopes = [];
const accountUpdates = [];
let reauthenticationRequests = 0;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
};
function json(response, status, data) {
  response.writeHead(status, { ...cors, "Content-Type": "application/json" });
  response.end(JSON.stringify(data));
}
function session(email) {
  const user = accounts.get(email);
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, role: "authenticated", exp: expiresAt })}.fake`;
  tokens.set(token, email);
  return { access_token: token, refresh_token: `refresh-${user.id}`, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, user };
}
const api = http.createServer(async (request, response) => {
  if (request.method === "OPTIONS") { response.writeHead(204, cors); response.end(); return; }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const url = new URL(request.url, `http://127.0.0.1:${apiPort}`);
  if (process.env.DEBUG_TEST) console.log(request.method, url.pathname);
  const email = tokens.get(request.headers.authorization?.replace(/^Bearer /, ""));
  if (url.pathname === "/auth/v1/signup") {
    accounts.set(body.email, { id: body.email, email: body.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
    json(response, 200, session(body.email));
  } else if (url.pathname === "/auth/v1/token" && accounts.has(body.email)) {
    json(response, 200, session(body.email));
  } else if (url.pathname === "/auth/v1/logout") {
    logoutScopes.push(url.searchParams.get("scope"));
    response.writeHead(204, cors); response.end();
  } else if (url.pathname === "/auth/v1/reauthenticate" && request.method === "GET" && email) {
    reauthenticationRequests += 1;
    json(response, 200, {});
  } else if (url.pathname === "/auth/v1/user" && request.method === "PUT" && email) {
    accountUpdates.push(body);
    if (body.password === "reauth-required" && (body.nonce !== "123456" || body.current_password !== "old-password")) {
      json(response, 422, { message: "Recent sign-in required" });
    } else {
      json(response, 200, { ...accounts.get(email), ...(body.email ? { new_email: body.email } : {}) });
    }
  } else if (url.pathname === "/rest/v1/workspaces" && email) {
    json(response, 200, workspaces.has(email) ? [workspaces.get(email)] : []);
  } else if (url.pathname === "/rest/v1/billing_accounts" && email) {
    json(response, 200, []);
  } else if (url.pathname === "/rest/v1/rpc/save_workspace" && email) {
    const current = workspaces.get(email);
    if ((current?.version || 0) !== body.p_expected_version) {
      json(response, 400, { code: "P0001", message: "WORKSPACE_CONFLICT" });
    } else {
      const version = (current?.version || 0) + 1;
      workspaces.set(email, { data: body.p_data, version });
      json(response, 200, version);
    }
  } else if (url.pathname === "/functions/v1/business-search" && email) {
    searchRequests += 1;
    json(response, 200, {
      place: "Seattle, United States",
      businesses: [
        { id: "N/1", name: "Maple Shop", category: "Store", location: "Seattle", website: "", point: { lat: 47.6, lon: -122.34 } },
        { id: "N/2", name: "Pine Shop", category: "Store", location: "Seattle", website: "", point: { lat: 47.6, lon: -122.30 } },
      ],
      quota: { reserved: true, limit: 25, used: 1 },
    });
  } else if (url.pathname === "/functions/v1/stripe-checkout" && email) {
    json(response, 503, { error: "Billing is unavailable. Try again later or contact support." });
  } else {
    json(response, 401, { message: "Mock request not authorized", path: url.pathname });
  }
});
const root = path.resolve("out");
const app = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, `http://127.0.0.1:${appPort}`).pathname);
  const file = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
  if (!file.startsWith(`${root}${path.sep}`)) { response.writeHead(403); response.end(); return; }
  fs.readFile(file, (error, data) => {
    if (error) { response.writeHead(404); response.end(); return; }
    const ext = path.extname(file);
    const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".webmanifest": "application/manifest+json", ".png": "image/png", ".txt": "text/plain" };
    response.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    response.end(data);
  });
});
const listen = (server, port) => new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
const waitText = async (page, selector, text) => {
  try {
    await page.waitForFunction(
      (target, value) => [...document.querySelectorAll(target)].some((element) => element.textContent.includes(value)),
      { timeout: 10000 }, selector, text,
    );
  } catch {
    throw new Error(`Could not find ${selector} containing ${text}. Page: ${await page.evaluate(() => document.body.innerText)}`);
  }
};
const clickText = async (page, selector, text) => {
  const elements = await page.$$(selector);
  for (const element of elements) {
    if ((await element.evaluate((node) => node.textContent)).includes(text)) {
      try { await element.evaluate((node) => node.click()); } catch (error) {
        console.error(await element.evaluate((node) => ({ html: node.outerHTML, rect: node.getBoundingClientRect().toJSON(), style: getComputedStyle(node).display })));
        throw error;
      }
      return;
    }
  }
  throw new Error(`Could not find ${selector} containing ${text}. Page: ${await page.evaluate(() => document.body.innerText)}`);
};
const fill = (page, selector, value) => page.$eval(selector, (element, text) => {
  const prototype = element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}, value);

(async () => {
  build(false);
  await listen(api, apiPort);
  await listen(app, appPort);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  try {
    const setupPage = await browser.newPage();
    await setupPage.setViewport({ width: 1600, height: 900 });
    await setupPage.goto(`http://127.0.0.1:${appPort}/`, { waitUntil: "networkidle0" });
    await waitText(setupPage, '[role="alert"]', "Supabase is not configured");
    assert.equal(await setupPage.$('input[type="email"]'), null);
    assert.equal(await setupPage.$$eval(".public-pricing .pricing-card", (cards) => cards.length), 5);
    assert.deepEqual(await setupPage.$$eval(".public-pricing .pricing-card", (cards) => cards.map((card) => [
      card.querySelector("h3").textContent,
      card.querySelector(".pricing-price").textContent,
      card.querySelector("li strong").textContent,
    ])), [
      ["Free", "$0 / mo", "25 monthly lead searches"],
      ["Starter", "$19 / mo", "100 monthly lead searches"],
      ["Pro", "$49 / mo", "250 monthly lead searches"],
      ["Pro+", "$75 / mo", "500 monthly lead searches"],
      ["Agency", "$99 / mo", "750 monthly lead searches"],
    ]);
    assert.equal(await setupPage.$$eval(".public-pricing .pricing-card", (cards) => new Set(cards.map((card) => card.getBoundingClientRect().top)).size), 1);
    await waitText(setupPage, ".public-pricing", "7 days free, card required");
    await waitText(setupPage, ".public-pricing", "Otherwise charged immediately");
    const agencyFeatures = await setupPage.$$eval(".pricing-card", (cards) =>
      [...cards].find((card) => card.querySelector("h3").textContent === "Agency").textContent);
    assert.match(agencyFeatures, /Everything in Pro\+Coming soon/);
    assert.equal(await setupPage.$$eval(".public-pricing .pricing-card button", (buttons) => buttons.every((button) => button.disabled)), true);
    await setupPage.close();
    build(true);
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("console", (message) => { if (message.type() === "error") console.error(message.text()); });
    page.on("pageerror", (error) => { pageErrors.push(error); console.error(error); });
    page.on("requestfailed", (request) => console.error(`Request failed: ${request.url()} ${request.failure()?.errorText}`));
    page.on("dialog", (dialog) => {
      void dialog.accept().catch((error) => {
        if (dialog.type() !== "beforeunload" || !error.message.includes("No dialog is showing")) throw error;
      });
    });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.hostname === "tile.openstreetmap.org") {
        void request.respond({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0AAAAABJRU5ErkJggg==", "base64") });
      } else if (url.hostname === "photon.komoot.io") {
        throw new Error("The frontend must not call Photon directly.");
      } else void request.continue();
    });
    await page.setViewport({ width: 375, height: 800, isMobile: true, hasTouch: true });
    await page.goto(`http://127.0.0.1:${appPort}/`, { waitUntil: "networkidle0" });
    assert.equal(await page.$$eval(".public-pricing .pricing-card", (cards) => new Set(cards.map((card) => card.getBoundingClientRect().top)).size), 5);
    await waitText(page, ".public-pricing", "Automated daily lead discovery");
    await page.evaluate(() => localStorage.setItem("leadhunter-prospects-v1", JSON.stringify({
      prospects: [{ id: "olivia-chen", status: "Contacted", draft: "Legacy draft" }],
      deletedSampleIds: [],
      businessProfile: { businessName: "Original Business", description: "Testing", coverage: "local", country: "United States", origin: "Seattle", distance: 25, unit: "miles", resultLimit: 30 },
    })));
    await clickText(page, ".public-pricing button", "Select Free");
    await waitText(page, '[role="alert"]', "Create an account to start on Free");
    await fill(page, 'input[type="email"]', "first@example.test");
    await fill(page, 'input[type="password"]', "password123");
    await clickText(page, "button", "Create account");
    await waitText(page, "button", "Import browser data");
    await page.evaluate(() => {
      const create = URL.createObjectURL;
      const revoke = URL.revokeObjectURL;
      const click = HTMLAnchorElement.prototype.click;
      URL.createObjectURL = (blob) => {
        window.testBrowserBackup = blob.text();
        return "blob:test-backup";
      };
      URL.revokeObjectURL = () => {};
      HTMLAnchorElement.prototype.click = function () { window.testBrowserBackupName = this.download; };
      window.restoreDownloadMethods = () => {
        URL.createObjectURL = create;
        URL.revokeObjectURL = revoke;
        HTMLAnchorElement.prototype.click = click;
      };
    });
    await clickText(page, "button", "Download browser data");
    const backup = await page.evaluate(async () => {
      const result = { name: window.testBrowserBackupName, data: await window.testBrowserBackup };
      window.restoreDownloadMethods();
      return result;
    });
    assert.equal(backup.name, "leadhunter-browser-data.json");
    assert.equal(JSON.parse(backup.data).businessProfile.businessName, "Original Business");
    await clickText(page, "button", "Import browser data");
    await page.waitForSelector(".sidebar-nav");
    await waitText(page, ".local-list-note", "Saved to your account");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.businessName, "Original Business");
    assert.equal(workspaces.get("first@example.test").data.prospects.find((p) => p.id === "olivia-chen").draft, "Legacy draft");
    assert.ok(await page.evaluate(() => localStorage.getItem("leadhunter-prospects-v1")));
    await waitText(page, ".notice", "Add your name to your business profile");
    const retainedProspects = JSON.stringify(workspaces.get("first@example.test").data.prospects);
    await clickText(page, ".topbar-right button", "Account settings");
    await waitText(page, "#account-settings-title", "Account settings");
    assert.equal(await page.$$eval(".profile-card button", (buttons) => buttons.every((button) => {
      const rect = button.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
    })), true, "account settings actions must fit on mobile");
    await fill(page, "#account-email", "first@example.test");
    await clickText(page, ".profile-form button", "Change email");
    await waitText(page, '[role="status"]', "different from your current address");
    assert.equal(accountUpdates.length, 0);
    await fill(page, "#account-email", "new@example.test");
    await clickText(page, ".profile-form button", "Change email");
    await waitText(page, '[role="status"]', "Check both your current and new email");
    assert.equal(accountUpdates.at(-1).email, "new@example.test");
    await waitText(page, ".profile-heading", "first@example.test");
    await fill(page, "#account-password", "new-password");
    await fill(page, "#account-password-confirm", "different-password");
    await clickText(page, ".profile-form button", "Change password");
    await waitText(page, '[role="status"]', "Passwords do not match");
    assert.equal(accountUpdates.length, 1);
    await fill(page, "#account-password", "reauth-required");
    await fill(page, "#account-password-confirm", "reauth-required");
    await clickText(page, ".profile-form button", "Change password");
    await waitText(page, '[role="status"]', "Recent sign-in required");
    await clickText(page, ".profile-form button", "Send verification code");
    await waitText(page, '[role="status"]', "check your confirmed email or phone");
    assert.equal(reauthenticationRequests, 1);
    await fill(page, "#account-current-password", "old-password");
    await fill(page, "#account-verification-code", "123456");
    await clickText(page, ".profile-form button", "Change password");
    await waitText(page, '[role="status"]', "Your password was updated");
    assert.equal(accountUpdates.at(-1).current_password, "old-password");
    assert.equal(accountUpdates.at(-1).nonce, "123456");
    assert.equal(await page.$eval("#account-password", (input) => input.value), "");
    assert.equal(await page.$eval("#account-current-password", (input) => input.value), "");
    assert.equal(await page.$eval("#account-verification-code", (input) => input.value), "");
    await clickText(page, "button", "Back to workspace");
    await waitText(page, ".business-profile-summary", "Original Business");
    assert.equal(JSON.stringify(workspaces.get("first@example.test").data.prospects), retainedProspects);
    await page.$eval(".profile-edit-button", (button) => button.click());
    assert.equal(await page.$('input[name="coverage"]'), null, "profile must not prompt for local versus nationwide search");
    assert.equal(await page.$$eval(".profile-form-actions button", (buttons) => buttons.every((button) => {
      const rect = button.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= document.documentElement.clientWidth;
    })), true, "profile actions must fit on mobile");
    await clickText(page, ".profile-form button", "Clear form");
    assert.equal(await page.$eval("#business-name", (input) => input.value), "");
    assert.equal(await page.$eval("#personal-name", (input) => input.value), "");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.businessName, "Original Business");
    await clickText(page, ".profile-form button", "Cancel");
    await waitText(page, ".business-profile-summary", "Original Business");
    await page.$eval(".profile-edit-button", (button) => button.click());
    await clickText(page, ".profile-form button", "Clear form");
    await fill(page, "#personal-name", "Jordan Smith");
    await fill(page, "#business-name", "Revised Business");
    await fill(page, ".profile-form textarea", "Testing");
    await fill(page, "#business-country", "United States");
    await fill(page, "#business-origin", "Seattle");
    await page.$eval('.profile-form button[type="submit"]', (button) => button.click());
    await waitText(page, ".saved-indicator", "Saved to your account");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.businessName, "Revised Business");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.personalName, "Jordan Smith");
    assert.equal(JSON.stringify(workspaces.get("first@example.test").data.prospects), retainedProspects);
    await page.$eval(".profile-edit-button", (button) => button.click());
    await fill(page, "#business-name", "Original Business");
    await page.$eval('.profile-form button[type="submit"]', (button) => button.click());
    await waitText(page, ".saved-indicator", "Saved to your account");
    await clickText(page, ".sidebar-nav button", "Find businesses");
    await waitText(page, ".search-disclaimer", "Local business search is currently unavailable");
    assert.equal(await page.$eval(".business-search-form button[type=submit]", (button) => button.disabled), true);
    await page.$eval(".business-search-form", (form) => form.requestSubmit());
    assert.equal(searchRequests, 0, "unavailable search must not call the provider");
    await clickText(page, ".sidebar-nav button", "Billing");
    await waitText(page, ".billing-panel", "Test mode only");
    await waitText(page, ".billing-panel", "500 monthly lead searches");
    await clickText(page, ".billing-panel button", "Choose Pro+");
    await waitText(page, ".billing-panel [role=alert]", "Billing is unavailable");
    await clickText(page, ".sidebar-nav button", "Territory Hunter");
    await page.waitForSelector(".territory-map .leaflet-tile-container");
    await waitText(page, ".territory-count", "No search results to estimate coverage yet");
    await clickText(page, "button", "Draw territory");
    await fill(page, "#territory-name", "Seattle");
    await page.$eval(".territory-map", (element) => element.scrollIntoView({ block: "center" }));
    for (const [x, y] of [[25, 25], [-25, 25], [-25, -25], [25, -25]]) {
      await page.$eval(".territory-map", (element, dx, dy) => {
        const rect = element.getBoundingClientRect();
        element.dispatchEvent(new MouseEvent("click", {
          bubbles: true,
          clientX: rect.left + (dx < 0 ? rect.width + dx : dx),
          clientY: rect.top + (dy < 0 ? rect.height + dy : dy),
        }));
      }, x, y);
    }
    await waitText(page, ".territory-editor", "4 vertices");
    await clickText(page, "button", "Save territory");
    await waitText(page, ".territory-count", "No search results to estimate coverage yet");
    await page.waitForFunction(() => document.querySelector(".saved-indicator")?.textContent.includes("Saved to your account"));
    assert.equal(workspaces.get("first@example.test").data.territories[0].name, "Seattle");
    await clickText(page, "button", "Draw territory");
    await page.evaluate(() => { window.confirm = () => false; });
    await clickText(page, ".sidebar-nav button", "Prospects");
    await waitText(page, ".territory-editor", "0 vertices");
    assert.match(await page.$eval(".saved-indicator", (element) => element.textContent), /Territory edits not saved/);
    await clickText(page, ".territory-editor button", "Cancel");
    await clickText(page, ".territory-list button", "Edit");
    const originalVertex = workspaces.get("first@example.test").data.territories[0].points[0];
    await page.$eval(".territory-vertex", (element) => {
      const rect = element.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: x, clientY: y, button: 1 }));
      element.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: x + 10, clientY: y + 10, buttons: 1 }));
      element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: x + 10, clientY: y + 10 }));
    });
    await fill(page, "#territory-name", "Seattle Metro");
    await clickText(page, "button", "Save territory");
    await page.waitForFunction(() => document.querySelector(".saved-indicator")?.textContent.includes("Saved to your account"));
    assert.equal(workspaces.get("first@example.test").data.territories[0].name, "Seattle Metro");
    assert.notDeepEqual(workspaces.get("first@example.test").data.territories[0].points[0], originalVertex);
    await page.select("#territory-prospect", "olivia-chen");
    await clickText(page, "button", "Place on map");
    await page.$eval(".territory-map", (element) => {
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    });
    await waitText(page, ".saved-indicator", "Saved to your account");
    assert.ok(workspaces.get("first@example.test").data.prospects.find((p) => p.id === "olivia-chen").point);
    await page.reload({ waitUntil: "networkidle0" });
    await waitText(page, ".business-profile-summary", "Original Business");
    await clickText(page, ".sidebar-nav button", "Territory Hunter");
    await waitText(page, ".territory-list", "Seattle Metro");
    assert.ok(await page.$(".prospect-pin"));
    await page.$eval(".leaflet-control-zoom-in", (button) => button.click());
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await clickText(page, ".sidebar-nav button", "Prospects");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 350)));
    assert.equal(pageErrors.some((error) => error.message.includes("_leaflet_pos")), false, "leaving during a zoom must not access the removed map");
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((button) => button.textContent === "Sign out" && !button.disabled));
    await page.$eval(".topbar-right button:last-of-type", (button) => button.click());
    await waitText(page, "button", "Create an account");
    assert.equal(logoutScopes.at(-1), "local");
    await clickText(page, "button", "Create an account");
    await waitText(page, "button", "Create account");
    await fill(page, 'input[type="email"]', "second@example.test");
    await fill(page, 'input[type="password"]', "password123");
    if (process.env.DEBUG_TEST) console.log("Second form:", await page.evaluate(() => [...document.querySelectorAll("input")].map((e) => ({ type: e.type, value: e.value, valid: e.validity.valid }))));
    await clickText(page, "button", "Create account");
    await page.waitForSelector("#business-name");
    assert.ok(!workspaces.has("second@example.test"), "a second user must not automatically import another browser's data");
    assert.deepEqual(await page.$$eval("#personal-name, #business-name, #business-country, #business-origin", (inputs) => inputs.map((input) => input.value)), ["", "", "", ""]);
    assert.equal(await page.$eval("#business-name", (input) => input.autocomplete), "off");
    assert.equal(await page.$eval("#personal-name", (input) => input.validity.valueMissing), true);
    await fill(page, "#personal-name", "Taylor Jones");
    await fill(page, ".profile-form textarea", "Second account");
    await fill(page, "#business-country", "United States");
    await fill(page, "#business-origin", "Portland");
    await fill(page, "#business-name", "   ");
    await page.$eval('.profile-form button[type="submit"]', (button) => button.click());
    await waitText(page, ".profile-form [role=alert]", "Enter your name, business name");
    assert.ok(!workspaces.has("second@example.test"));
    await fill(page, "#business-name", "Second Business");
    await page.$eval('.profile-form button[type="submit"]', (button) => button.click());
    await page.waitForSelector(".sidebar-nav");
    await waitText(page, ".local-list-note", "Saved to your account");
    assert.equal(workspaces.get("second@example.test").data.businessProfile.businessName, "Second Business");
    assert.equal(workspaces.get("second@example.test").data.businessProfile.personalName, "Taylor Jones");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.businessName, "Original Business");
    assert.deepEqual(workspaces.get("second@example.test").data.territories, []);
    assert.equal(workspaces.get("first@example.test").data.territories[0].name, "Seattle Metro");
    await page.$eval(".topbar-right button:last-of-type", (button) => button.click());
    await waitText(page, "button", "Create an account");
    delete workspaces.get("first@example.test").data.businessProfile.personalName;
    workspaces.get("first@example.test").data.businessProfile.coverage = "nationwide";
    workspaces.get("first@example.test").data.businessProfile.origin = "";
    const legacyVersion = workspaces.get("first@example.test").version;
    await fill(page, 'input[type="email"]', "first@example.test");
    await fill(page, 'input[type="password"]', "password123");
    await clickText(page, "button", "Sign in");
    await waitText(page, ".business-profile-summary", "Original Business");
    await waitText(page, ".notice", "Add your name to your business profile");
    assert.equal(workspaces.get("first@example.test").version, legacyVersion);
    assert.equal(workspaces.get("first@example.test").data.businessProfile.personalName, undefined);
    assert.equal(workspaces.get("first@example.test").data.businessProfile.coverage, "nationwide");
    assert.equal(workspaces.get("first@example.test").data.prospects.find((p) => p.id === "olivia-chen").draft, "Legacy draft");
    await clickText(page, ".sidebar-nav button", "Find businesses");
    await waitText(page, ".search-disclaimer", "Add a local starting point");
    assert.equal(await page.$eval(".business-search-form button[type=submit]", (button) => button.disabled), true);
    assert.equal(workspaces.get("first@example.test").version, legacyVersion, "opening local search must not rewrite a nationwide profile");
    await page.$eval(".profile-edit-button", (button) => button.click());
    await fill(page, "#personal-name", "Jordan Smith");
    await fill(page, "#business-origin", "Seattle");
    await page.$eval('.profile-form button[type="submit"]', (button) => button.click());
    await waitText(page, ".saved-indicator", "Saved to your account");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.personalName, "Jordan Smith");
    assert.equal(workspaces.get("first@example.test").data.businessProfile.coverage, "nationwide");
    await clickText(page, ".sidebar-nav button", "Territory Hunter");
    await waitText(page, ".territory-list", "Seattle Metro");
    await page.evaluate(() => { window.confirm = () => true; });
    await clickText(page, ".territory-list button", "Delete");
    await page.waitForFunction(() => document.querySelector(".saved-indicator")?.textContent.includes("Saved to your account"));
    assert.deepEqual(workspaces.get("first@example.test").data.territories, []);
    await page.$eval(".topbar-right button:last-of-type", (button) => button.click());
    await waitText(page, "button", "Create an account");
    await fill(page, 'input[type="email"]', "second@example.test");
    await fill(page, 'input[type="password"]', "password123");
    await clickText(page, "button", "Sign in");
    await waitText(page, ".business-profile-summary", "Second Business");
    await waitText(page, ".account-row", "Taylor Jones");
    workspaces.get("second@example.test").version += 1;
    await page.$eval(".profile-edit-button", (button) => button.click());
    await page.waitForSelector("#business-name");
    await fill(page, "#business-name", "Conflicting Change");
    await page.$eval('.profile-form button[type="submit"]', (button) => button.click());
    await waitText(page, ".save-error", "changed in another tab or device");
    assert.equal(workspaces.get("second@example.test").data.businessProfile.businessName, "Second Business");
    assert.equal(await page.$eval(".save-error button:last-child", (element) => element.textContent), "Download backup");
    assert.equal(await page.$eval(".topbar-right button:last-of-type", (element) => element.disabled), true);
    await page.reload({ waitUntil: "networkidle0" });
    await waitText(page, "h1", "Recover unsaved changes");
    const recovery = await page.evaluate(() => sessionStorage.getItem("leadhunter-unsaved-v1:second@example.test"));
    assert.ok(recovery);
    await page.evaluate(() => { window.confirm = () => true; });
    await clickText(page, "button", "Import recovery copy");
    await waitText(page, '[role="alert"]', "cannot be merged automatically");
    assert.equal(await page.evaluate(() => sessionStorage.getItem("leadhunter-unsaved-v1:second@example.test")), recovery);
    assert.equal(workspaces.get("second@example.test").data.businessProfile.businessName, "Second Business");
    console.log("Browser setup, accounts, territory drawing/editing, coverage, import and recovery passed (mock Supabase).");
  } finally {
    await browser.close();
    await Promise.all([new Promise((resolve) => app.close(resolve)), new Promise((resolve) => api.close(resolve))]);
  }
})().catch((error) => { console.error(error); process.exitCode = 1; app.close(); api.close(); });

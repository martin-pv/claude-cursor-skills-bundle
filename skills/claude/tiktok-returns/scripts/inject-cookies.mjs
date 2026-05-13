#!/usr/bin/env node
/**
 * inject-cookies.mjs
 *
 * Starts a fresh Browserbase session via browse CLI and injects saved cookies
 * so the autobrowse inner agent starts already authenticated.
 *
 * Usage:
 *   node scripts/inject-cookies.mjs --platform amazon
 *   node scripts/inject-cookies.mjs --platform tiktok
 */

import "dotenv/config";
import { execSync } from "child_process";
import { readFileSync, existsSync } from "fs";
import WebSocket from "ws";

const BB_API = "https://api.browserbase.com/v1";
const headers = {
  "X-BB-API-Key": process.env.BROWSERBASE_API_KEY,
  "Content-Type": "application/json",
};

function getArg(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 ? process.argv[i + 1] : null;
}

const platform = getArg("--platform") || "amazon";
const cookieFile = platform === "tiktok" ? "tiktok-cookies.json" : "amazon-cookies.json";
const targetUrl = platform === "tiktok"
  ? "https://shop.tiktok.com/account/orders"
  : "https://www.amazon.com";

if (!existsSync(cookieFile)) {
  console.error(`Cookie file not found: ${cookieFile}`);
  console.error(`Run: node scripts/bootstrap-${platform}-session.mjs`);
  process.exit(1);
}

const cookies = JSON.parse(readFileSync(cookieFile, "utf8"));
console.log(`Loaded ${cookies.length} cookies from ${cookieFile}`);

async function injectCookiesViaCDP(cdpWsUrl, cookies) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(cdpWsUrl);
    let pending = cookies.length;
    let msgId = 1;

    ws.on("open", () => {
      // Enable network domain first
      ws.send(JSON.stringify({ id: msgId++, method: "Network.enable" }));

      for (const cookie of cookies) {
        const setCookieMsg = {
          id: msgId++,
          method: "Network.setCookie",
          params: {
            name: cookie.name,
            value: cookie.value,
            domain: cookie.domain,
            path: cookie.path || "/",
            secure: cookie.secure || false,
            httpOnly: cookie.httpOnly || false,
            sameSite: cookie.sameSite,
            expires: cookie.expires,
          },
        };
        ws.send(JSON.stringify(setCookieMsg));
      }
    });

    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id && msg.id > 1) {
        pending--;
        if (pending <= 0) {
          ws.close();
          resolve();
        }
      }
    });

    ws.on("error", reject);
    setTimeout(() => { ws.close(); reject(new Error("CDP inject timeout")); }, 30000);
  });
}

async function main() {
  console.log(`Injecting ${platform} cookies via Browserbase...`);

  // Stop any existing browse session
  try { execSync("browse stop", { stdio: "pipe" }); } catch {}
  await new Promise(r => setTimeout(r, 1000));

  // Start fresh remote session
  execSync("browse env remote", { stdio: "inherit" });
  await new Promise(r => setTimeout(r, 2000));

  // Create a Browserbase session to get CDP URL
  const sessionRes = await fetch(`${BB_API}/sessions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ projectId: process.env.BROWSERBASE_PROJECT_ID }),
  });
  const session = await sessionRes.json();

  if (!session.id) {
    console.error("Failed to create Browserbase session");
    process.exit(1);
  }

  const debugRes = await fetch(`${BB_API}/sessions/${session.id}/debug`, { headers });
  const debug = await debugRes.json();
  const cdpWsUrl = debug.wsUrl || session.connectUrl;

  // Navigate to target URL first (cookies need a page context)
  console.log(`Opening ${targetUrl}...`);
  execSync(`browse newpage "${targetUrl}"`, { stdio: "inherit" });
  await new Promise(r => setTimeout(r, 3000));

  // Inject cookies
  console.log("Injecting cookies via CDP...");
  await injectCookiesViaCDP(cdpWsUrl, cookies);
  console.log("Cookies injected");

  // Reload to apply cookies
  execSync("browse reload", { stdio: "inherit" });
  await new Promise(r => setTimeout(r, 2000));

  // Verify auth state
  const titleOutput = execSync("browse get title", { encoding: "utf8" }).trim();
  console.log(`Page title: ${titleOutput}`);

  const signInPhrases = ["sign in", "sign-in", "log in", "login"];
  const titleLower = titleOutput.toLowerCase();
  const isLoggedIn = !signInPhrases.some(p => titleLower.includes(p));

  if (isLoggedIn) {
    console.log(`✓ Authenticated on ${platform} — ready for autobrowse iterations`);
  } else {
    console.warn(`⚠ Title suggests not logged in: "${titleOutput}"`);
    console.warn(`Cookies may have expired — re-run: node scripts/bootstrap-${platform}-session.mjs`);
    process.exit(1);
  }
}

main().catch(console.error);

#!/usr/bin/env node
/**
 * bootstrap-amazon-session.mjs
 *
 * Creates a Browserbase session, auto-fills Amazon login from keychain,
 * prints the live-view URL for 2FA approval, then extracts and saves cookies.
 *
 * Run once; cookies last ~30 days. Re-run when iterations start hitting Sign-In pages.
 *
 * Usage: node scripts/bootstrap-amazon-session.mjs
 */

import "dotenv/config";
import { execSync } from "child_process";
import { writeFileSync } from "fs";
import { createInterface } from "readline";
import WebSocket from "ws";

const BB_API = "https://api.browserbase.com/v1";
const headers = {
  "X-BB-API-Key": process.env.BROWSERBASE_API_KEY,
  "Content-Type": "application/json",
};

function keychainGet(service, account) {
  try {
    return execSync(
      `security find-generic-password -a "${account}" -s "${service}" -w 2>/dev/null`
    ).toString().trim();
  } catch {
    return null;
  }
}

function waitForEnter(prompt) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, () => { rl.close(); resolve(); });
  });
}

async function getCookiesViaCDP(cdpWsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(cdpWsUrl);
    const id = 1;
    ws.on("open", () => {
      ws.send(JSON.stringify({ id, method: "Network.getAllCookies" }));
    });
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id === id) {
        ws.close();
        resolve(msg.result?.cookies ?? []);
      }
    });
    ws.on("error", reject);
    setTimeout(() => { ws.close(); reject(new Error("CDP timeout")); }, 15000);
  });
}

async function main() {
  const email = process.env.AMAZON_EMAIL || "mpetrov4@me.com";
  const password = keychainGet("amazon_password", email);

  if (!password) {
    console.log("No Amazon password in keychain. Add it with:");
    console.log(`  security add-generic-password -a "${email}" -s "amazon_password" -w "YOUR_PASSWORD"`);
    process.exit(1);
  }

  console.log("Creating Browserbase session...");
  const sessionRes = await fetch(`${BB_API}/sessions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ projectId: process.env.BROWSERBASE_PROJECT_ID }),
  });
  const session = await sessionRes.json();

  if (!session.id) {
    console.error("Failed to create session:", JSON.stringify(session));
    process.exit(1);
  }

  console.log(`Session: ${session.id}`);

  // Get debug/live-view URL
  const debugRes = await fetch(`${BB_API}/sessions/${session.id}/debug`, { headers });
  const debug = await debugRes.json();
  const liveViewUrl = debug.debuggerFullscreenUrl;
  const cdpWsUrl = debug.wsUrl || session.connectUrl;

  console.log("\n=== LIVE VIEW URL (open in browser) ===");
  console.log(liveViewUrl);
  console.log("========================================\n");
  console.log(`Auto-filling: ${email} / [password from keychain]`);
  console.log("You will need to approve any 2FA/OTP prompt in the live view.\n");

  // Use browse CLI to navigate and fill login form
  try {
    execSync(`browse stop 2>/dev/null || true`, { stdio: "inherit" });
    // Wait a moment for the session to be ready
    await new Promise(r => setTimeout(r, 2000));

    // Navigate to Amazon sign-in
    execSync(`browse newpage "https://www.amazon.com/ap/signin?openid.pape.max_auth_age=0&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.assoc_handle=usflex&openid.mode=checkid_setup&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.ns.pape=http%3A%2F%2Fspecs.openid.net%2Fextensions%2Fpape%2F1.0"`, { stdio: "inherit" });
    await new Promise(r => setTimeout(r, 2000));

    // Fill email
    execSync(`browse fill "#ap_email" "${email}"`, { stdio: "inherit" });
    execSync(`browse click "#continue"`, { stdio: "inherit" });
    await new Promise(r => setTimeout(r, 2000));

    // Fill password
    execSync(`browse fill "#ap_password" "${password}"`, { stdio: "inherit" });
    execSync(`browse click "#signInSubmit"`, { stdio: "inherit" });
    await new Promise(r => setTimeout(r, 2000));
  } catch (e) {
    console.log("Browse fill attempted (may have partial errors — check live view):", e.message);
  }

  console.log("If 2FA is required, complete it in the live view URL above.");
  await waitForEnter("Press ENTER once you are fully signed in to Amazon...");

  // Extract cookies via CDP
  console.log("Extracting cookies via CDP...");
  let cookies = [];
  try {
    cookies = await getCookiesViaCDP(cdpWsUrl);
    const amazonCookies = cookies.filter(c => c.domain.includes("amazon.com"));
    console.log(`Extracted ${amazonCookies.length} amazon.com cookies`);
    writeFileSync("amazon-cookies.json", JSON.stringify(amazonCookies, null, 2));
    console.log("Saved to amazon-cookies.json");
  } catch (e) {
    console.error("CDP cookie extraction failed:", e.message);
    console.log("Manual fallback: export cookies from browser DevTools and save to amazon-cookies.json");
  }

  // Clean up session
  try {
    await fetch(`${BB_API}/sessions/${session.id}`, { method: "DELETE", headers });
    execSync(`browse stop 2>/dev/null || true`);
  } catch {}

  console.log("\nDone. Run `npm run inject-amazon` before each autobrowse iteration.");
}

main().catch(console.error);

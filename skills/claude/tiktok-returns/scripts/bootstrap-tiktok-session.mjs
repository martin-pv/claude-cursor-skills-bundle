#!/usr/bin/env node
/**
 * bootstrap-tiktok-session.mjs
 *
 * Creates a Browserbase session, navigates to TikTok Shop login,
 * prints live-view URL for manual sign-in + 2FA, then extracts and saves cookies.
 *
 * Usage: node scripts/bootstrap-tiktok-session.mjs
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
  const email = process.env.TIKTOK_EMAIL || "mpetrov4@me.com";
  const password = keychainGet("tiktok_password", email);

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

  const debugRes = await fetch(`${BB_API}/sessions/${session.id}/debug`, { headers });
  const debug = await debugRes.json();
  const liveViewUrl = debug.debuggerFullscreenUrl;
  const cdpWsUrl = debug.wsUrl || session.connectUrl;

  console.log("\n=== LIVE VIEW URL (open in browser to sign in) ===");
  console.log(liveViewUrl);
  console.log("====================================================\n");

  try {
    execSync(`browse stop 2>/dev/null || true`);
    await new Promise(r => setTimeout(r, 2000));
    execSync(`browse newpage "https://shop.tiktok.com/account/orders"`, { stdio: "inherit" });
    await new Promise(r => setTimeout(r, 3000));

    if (password) {
      // TikTok Shop login flow — may vary; best effort fill
      console.log(`Auto-filling: ${email}`);
      execSync(`browse fill "input[type='email'], input[name='email'], #email" "${email}" 2>/dev/null || true`, { stdio: "inherit" });
      execSync(`browse fill "input[type='password'], input[name='password'], #password" "${password}" 2>/dev/null || true`, { stdio: "inherit" });
      execSync(`browse click "button[type='submit'], .login-btn 2>/dev/null || true"`, { stdio: "inherit" });
    } else {
      console.log("No TikTok password in keychain — sign in manually in the live view.");
      console.log("To add: security add-generic-password -a \"mpetrov4@me.com\" -s \"tiktok_password\" -w \"YOUR_PASSWORD\"");
    }
  } catch (e) {
    console.log("Navigation attempted:", e.message);
  }

  await waitForEnter("Press ENTER once you are fully signed in to TikTok Shop...");

  let cookies = [];
  try {
    cookies = await getCookiesViaCDP(cdpWsUrl);
    const tiktokCookies = cookies.filter(c =>
      c.domain.includes("tiktok.com") || c.domain.includes("bytedance.com")
    );
    console.log(`Extracted ${tiktokCookies.length} TikTok cookies`);
    writeFileSync("tiktok-cookies.json", JSON.stringify(tiktokCookies, null, 2));
    console.log("Saved to tiktok-cookies.json");
  } catch (e) {
    console.error("CDP cookie extraction failed:", e.message);
  }

  try {
    await fetch(`${BB_API}/sessions/${session.id}`, { method: "DELETE", headers });
    execSync(`browse stop 2>/dev/null || true`);
  } catch {}

  console.log("\nDone. Run `npm run inject-tiktok` before each autobrowse iteration.");
}

main().catch(console.error);

#!/usr/bin/env node
// Re-measures the homepage checks behind the AspenTech Web Diagnostic (2026-09-04)
// and prints each metric next to its baseline so changes are visible at a glance.
//
// Usage:  node scripts/web-diagnostic.mjs [--json out.json] [url ...]
// Defaults to both AspenTech homepages. Needs Chromium (CHROME env or the
// Playwright install at /opt/pw-browsers/chromium) and curl on PATH.

import { spawn, execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = process.env.CHROME || "/opt/pw-browsers/chromium";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";
const VIEWPORT = { width: 1380, height: 868 };

// Values recorded on 2026-09-04. null = not measured then.
const BASELINE = {
  "https://www.aspentech.com/": {
    lang: null, h1Count: 4, jsonLd: 0, canonical: null, ogTags: null,
    imgTotal: 12, imgMissingAlt: 9, links: 219, externalLinks: 6,
    interactive: 263, smallTargets: 136, autoplayVideos: 4, carousel: true,
    skipLink: false, hasMain: false, rootZoom: 1, sitecoreText: true,
    cssKB: 646, sheets: 22, outlineNone: 34, focusVisible: 2, reducedMotion: 0,
    robotsStatus: 200, crawlDelay: "10", robotsSitemap: false, aiBots: [],
    sitemapStatus: null, azureLinks: 0,
  },
  "https://aspentech.ai/": {
    lang: null, h1Count: null, jsonLd: 0, canonical: false, ogTags: 0,
    imgTotal: 29, imgMissingAlt: 16, links: null, externalLinks: null,
    mainLinks: 35, mainExternal: 35,
    interactive: null, smallTargets: null, autoplayVideos: null, carousel: null,
    skipLink: false, hasMain: true, rootZoom: 1.18194, sitecoreText: false,
    cssKB: 388, sheets: 4, outlineNone: 31, focusVisible: 16, reducedMotion: 32,
    robotsStatus: 404, crawlDelay: null, robotsSitemap: false, aiBots: [],
    sitemapStatus: 404, azureLinks: 1,
    stagingHost: "mc-5bff3564-d8be-4aee-9081-d3ce-cd.azurewebsites.net", stagingStatus: 200,
  },
};

const args = process.argv.slice(2);
let jsonOut = null;
const urls = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") jsonOut = args[++i];
  else urls.push(args[i]);
}
if (!urls.length) urls.push(...Object.keys(BASELINE));

function curl(url, extra = []) {
  try {
    const out = execFileSync("curl", ["-sS", "-L", "--max-time", "40", "-A", UA,
      "-w", "\n__STATUS__%{http_code}__CT__%{content_type}", ...extra, url],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const m = out.match(/\n__STATUS__(\d+)__CT__(.*)$/s);
    return { status: m ? Number(m[1]) : 0, contentType: m ? m[2] : "", body: m ? out.slice(0, m.index) : out };
  } catch (e) {
    return { status: 0, contentType: "", body: "", error: String(e.message).split("\n")[0] };
  }
}

async function launchChrome() {
  const proc = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu",
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`, `--user-agent=${UA}`,
    "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "pipe", "pipe"] });
  const wsUrl = await new Promise((res, rej) => {
    let buf = "";
    proc.stderr.on("data", (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) res(m[1]);
    });
    proc.on("exit", (c) => rej(new Error(`chrome exited ${c}: ${buf}`)));
    setTimeout(() => rej(new Error("chrome did not start: " + buf)), 20000);
  });
  const port = new URL(wsUrl).port;
  return { proc, port };
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; 
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } else if (m.method) this.events.push(m); }; }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async waitEvent(name, timeout = 30000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { const i = this.events.findIndex((e) => e.method === name); if (i >= 0) return this.events.splice(i, 1)[0]; await new Promise((r) => setTimeout(r, 50)); } throw new Error("timeout waiting " + name); }
}

const PAGE_SCRIPT = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const host = location.hostname.replace(/^www\\./, "");
  const isExt = (a) => { try { const u = new URL(a.href, location.href); return !u.hostname.replace(/^www\\./, "").endsWith(host); } catch { return false; } };
  const links = [...document.querySelectorAll("a[href]")];
  const main = document.querySelector("main");
  const mainLinks = main ? [...main.querySelectorAll("a[href]")] : [];
  const inter = [...document.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,[role=button],[tabindex]:not([tabindex='-1'])")].filter(vis);
  const small = inter.filter((el) => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; });
  const imgs = [...document.querySelectorAll("img")];
  const text = document.body ? document.body.innerText : "";
  const scenario = [...document.querySelectorAll("*")].filter((el) => el.children.length === 0 && /^\\s*scenario\\s*$/i.test(el.textContent || "")).slice(0, 3).map((el) => { const cs = getComputedStyle(el); return { color: cs.color, fontSize: cs.fontSize, opacity: cs.opacity }; });
  return {
    title: document.title,
    lang: document.documentElement.getAttribute("lang"),
    h1Count: document.querySelectorAll("h1").length,
    h1Text: [...document.querySelectorAll("h1")].map((h) => h.textContent.trim().replace(/\\s+/g, " ")).slice(0, 8),
    jsonLd: document.querySelectorAll('script[type="application/ld+json"]').length,
    canonical: !!document.querySelector('link[rel="canonical"]'),
    ogTags: document.querySelectorAll('meta[property^="og:"]').length,
    imgTotal: imgs.length,
    imgMissingAlt: imgs.filter((i) => !i.hasAttribute("alt") || i.getAttribute("alt").trim() === "").length,
    links: links.length,
    externalLinks: links.filter(isExt).length,
    mainLinks: mainLinks.length,
    mainExternal: mainLinks.filter(isExt).length,
    azureLinks: links.filter((a) => /azurewebsites\\.net/i.test(a.href)).length,
    azureHrefs: links.filter((a) => /azurewebsites\\.net/i.test(a.href)).map((a) => a.href).slice(0, 5),
    interactive: inter.length,
    smallTargets: small.length,
    smallExamples: small.slice(0, 5).map((el) => { const r = el.getBoundingClientRect(); return (el.textContent.trim().replace(/\\s+/g, " ").slice(0, 30) || el.tagName) + " " + Math.round(r.width) + "x" + Math.round(r.height); }),
    autoplayVideos: document.querySelectorAll("video[autoplay]").length,
    carousel: !!document.querySelector('[class*="carousel" i],[class*="slider" i],[class*="swiper" i],[class*="slick" i]'),
    skipLink: [...document.querySelectorAll('a[href^="#"]')].some((a) => /skip/i.test(a.textContent)),
    hasMain: !!main,
    rootZoom: Number(getComputedStyle(document.documentElement).zoom) || 1,
    zoomScript: [...document.querySelectorAll("script:not([src])")].some((s) => /\\.zoom\\s*=/.test(s.textContent)),
    sitecoreText: /Sitecore Version/i.test(text),
    textLength: text.length,
    stylesheets: [...document.querySelectorAll('link[rel~="stylesheet"][href]')].map((l) => l.href),
    inlineCss: [...document.querySelectorAll("style")].map((s) => s.textContent).join("\\n"),
    scenario,
  };
})()`;

function cssStats(cssText) {
  const count = (re) => (cssText.match(re) || []).length;
  return {
    cssKB: Math.round(Buffer.byteLength(cssText, "utf8") / 1024),
    outlineNone: count(/outline\s*:\s*(none|0)(px)?\b/gi),
    focusVisible: count(/:focus-visible/gi),
    reducedMotion: count(/prefers-reduced-motion/gi),
  };
}

function robotsStats(url) {
  const origin = new URL(url).origin;
  const r = curl(origin + "/robots.txt");
  const isText = /text\/plain/i.test(r.contentType) && r.status === 200;
  const body = isText ? r.body : "";
  const bots = ["GPTBot", "ClaudeBot", "PerplexityBot", "CCBot", "Google-Extended", "anthropic-ai", "OAI-SearchBot"];
  const cd = body.match(/crawl-delay\s*:\s*(\S+)/i);
  const s = curl(origin + "/sitemap.xml");
  return {
    robotsStatus: r.status, robotsIsText: isText, crawlDelay: cd ? cd[1] : null,
    robotsSitemap: /^\s*sitemap\s*:/im.test(body),
    aiBots: bots.filter((b) => new RegExp("user-agent\\s*:\\s*" + b, "i").test(body)),
    sitemapStatus: s.status, sitemapIsXml: /xml/i.test(s.contentType) && s.status === 200,
  };
}

async function measure(url, cdp) {
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Page.navigate", { url });
  await cdp.waitEvent("Page.loadEventFired", 60000);
  await new Promise((r) => setTimeout(r, 4000)); // let hydration and carousels settle
  const { result } = await cdp.send("Runtime.evaluate", { expression: PAGE_SCRIPT, returnByValue: true });
  const page = result.value;
  let css = page.inlineCss || "";
  for (const href of page.stylesheets) { const r = curl(href); if (r.status === 200) css += "\n" + r.body; }
  const out = { url, measuredAt: new Date().toISOString(), ...page, sheets: page.stylesheets.length, ...cssStats(css), ...robotsStats(url) };
  delete out.inlineCss;
  const base = BASELINE[url];
  if (base && base.stagingHost) {
    const r = curl("https://" + base.stagingHost + "/", ["-o", "/dev/null", "-I"]);
    out.stagingStatus = r.status;
  }
  return out;
}

function report(url, now) {
  const base = BASELINE[url] || {};
  const keys = ["lang", "h1Count", "jsonLd", "canonical", "ogTags", "imgTotal", "imgMissingAlt", "links", "externalLinks",
    "mainLinks", "mainExternal", "azureLinks", "stagingStatus", "interactive", "smallTargets", "autoplayVideos", "carousel",
    "skipLink", "hasMain", "rootZoom", "zoomScript", "sitecoreText", "sheets", "cssKB", "outlineNone", "focusVisible",
    "reducedMotion", "robotsStatus", "crawlDelay", "robotsSitemap", "aiBots", "sitemapStatus"];
  const fmt = (v) => v === undefined || v === null ? "—" : Array.isArray(v) ? (v.length ? v.join(",") : "none") : String(v);
  console.log(`\n${url}  (measured ${now.measuredAt})`);
  console.log(`${"metric".padEnd(16)} ${"2026-09-04".padEnd(14)} ${"now".padEnd(14)} change`);
  for (const k of keys) {
    const b = base[k], n = now[k];
    const changed = b !== undefined && b !== null && n !== undefined && fmt(b) !== fmt(n);
    console.log(`${k.padEnd(16)} ${fmt(b).padEnd(14)} ${fmt(n).padEnd(14)} ${changed ? "CHANGED" : b == null ? "(no baseline)" : ""}`);
  }
  if (now.h1Text?.length) console.log("h1:", now.h1Text.join(" | "));
  if (now.azureHrefs?.length) console.log("azure:", now.azureHrefs.join(" "));
  if (now.smallExamples?.length) console.log("small targets:", now.smallExamples.join("; "));
  if (now.scenario?.length) console.log("scenario label:", JSON.stringify(now.scenario));
}

const { proc, port } = await launchChrome();
const results = [];
try {
  for (const url of urls) {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    const cdp = new CDP(ws);
    try { const now = await measure(url, cdp); results.push(now); report(url, now); }
    catch (e) { console.error(`\n${url}: FAILED: ${e.message}`); results.push({ url, error: e.message }); }
    ws.close();
  }
} finally { proc.kill(); }
if (jsonOut) { writeFileSync(jsonOut, JSON.stringify(results, null, 2)); console.log("\nwrote", jsonOut); }

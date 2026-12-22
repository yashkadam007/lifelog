// Drives the built app in Chrome against a throwaway database filled with made-up entries.
// Usage: node smoke.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const root = path.resolve(import.meta.dirname, ".."), data = mkdtempSync(path.join(tmpdir(), "lifelog-smoke-"));
const shots = process.argv[2]; if (shots) mkdirSync(shots, { recursive: true });
const base = "http://localhost:8099";
const server = spawn(path.join(root, ".venv/bin/uvicorn"), ["--factory", "lifelog.api.app:create_app", "--port", "8099", "--no-access-log"], {
  cwd: root, stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, LIFELOG_DATA_DIR: data, LIFELOG_BACKUP_DIR: path.join(data, "b"), LIFELOG_WEB_DIR: path.join(root, "web/out"), LIFELOG_HOSTS: "localhost:8099" },
});
const call = async (url, method = "GET", body) => {
  const reply = await fetch(base + "/api" + url, { method, headers: { "X-Lifelog": "1", "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  if (!reply.ok) throw new Error(`${url}: ${await reply.text()}`);
  return reply.status === 204 ? null : reply.json();
};
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  for (let i = 0; ; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch { if (i > 60) throw new Error("server did not start"); } await new Promise((r) => setTimeout(r, 150)); }
  const { today } = await call("/status");
  const day = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10), y = day(-1);
  await call("/entries", "POST", [
    { title: "Morning run", day: y, category: "exercise", activity: "run", start_min: 390, end_min: 465, distance_km: 12.4 },
    { title: "Audiobook", day: y, category: "learning", start_min: 390, end_min: 450 },
    { title: "Breakfast", day: y, category: "food", start_min: 495, end_min: 540, people: ["Asha"] },
    { title: "Museum", day: y, category: "outings", start_min: 600, end_min: 780, people: ["Asha", "Dev"] },
    { title: "Call", day: y, start_min: 735, end_min: 795 },
    { title: "Lunch", day: y, category: "food", start_min: 750, end_min: 840, place: "Corner Cafe, Pune" },
    { title: "Dinner", day: y, category: "food", status: "planned", start_min: 1200, end_min: 1350, place: "Old Mill, Pune", people: ["Dev"] },
    { title: "Late show", day: y, category: "outings", start_min: 1380, end_min: 1480 },
    { title: "Read 40 pages", day: y, category: "learning", duration_min: 60 },
  ]);
  await call("/entries", "POST", [
    ...[-3, -5, -8, -10, -12, -15, -17, -20, -24, -29, -33].map((n, i) => ({ title: "Run", day: day(n), category: "exercise", activity: "run", start_min: 380, end_min: 440, distance_km: 6 + i % 5 })),
    { title: "Flight", day: day(-4), category: "travel", start_min: 540, end_min: 750 },
  ]);
  const trip = await call("/chapters", "POST", { title: "Winter break in Pune", type: "trip", start_day: day(-4), end_day: day(3), people: ["Asha"], stops: [{ title: "City", start_day: day(-4), end_day: day(-1) }, { title: "Hills", start_day: day(-1), end_day: day(3) }] });
  const habit = await call("/chapters", "POST", { title: "Half marathon", type: "habit", start_day: day(-60), end_day: day(40), rule_category: "exercise", rule_word: "run", goal: "Finish in under two hours" });
  await call("/chapters", "POST", { title: "Wedding", type: "home", start_day: day(20), end_day: day(24) });
  await call("/chapters", "POST", { title: "Lake trip", type: "trip", start_day: day(-200), end_day: day(-195) });

  const problems = [];
  const open = async (options) => {
    const page = await (await browser.newContext(options)).newPage();
    page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    page.on("pageerror", (e) => problems.push(e.message));
    return page;
  };
  const sizes = { desktop: { viewport: { width: 1360, height: 960 } }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
  // Every visible piece of text must stand out from what is painted behind it.
  const faint = () => {
    const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const rgba = (c) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); return [...paint.getImageData(0, 0, 1, 1).data]; };
    const light = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const found = [];
    for (const el of document.querySelectorAll("body *")) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !el.getClientRects().length || ["SCRIPT", "STYLE", "OPTION"].includes(el.tagName) || el.closest(":disabled, .outside")) continue;
      let back = null;
      for (let at = el; at && !back; at = at.parentElement) { const c = rgba(getComputedStyle(at).backgroundColor); if (c[3] > 250) back = c; }
      const a = light(rgba(getComputedStyle(el).color).slice(0, 3)), b = light((back ?? [255, 255, 255]).slice(0, 3)), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      if (ratio < 4.5) found.push(`${el.textContent.trim().slice(0, 24)} (${el.className || el.tagName}) ${ratio.toFixed(1)}`);
    }
    return [...new Set(found)];
  };
  sizes["desktop-dark"] = { ...sizes.desktop, colorScheme: "dark" }; sizes["phone-dark"] = { ...sizes.phone, colorScheme: "dark" };
  for (const [size, options] of Object.entries(sizes)) {
    const page = await open(options);
    const look = async (name, url, text) => {
      await page.goto(base + url);
      await page.getByText(text).first().waitFor();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, `${size} ${name} scrolls sideways by ${wide}px`);
      assert.deepEqual(await page.evaluate(faint), [], `${size} ${name} has text that is hard to read`);
      if (shots) await page.screenshot({ path: path.join(shots, `${size}-${name}.png`) });
    };
    await look("day", `/?day=${y}`, "Morning run");
    await look("week", `/week/?day=${y}`, "Winter break in Pune");
    await look("month", `/month/?day=${y}`, "Winter break in Pune");
    await look("chapters", "/chapters/", "Half marathon");
    await look("trip", `/chapter/?id=${trip.id}`, "Where the time went");
    await look("habit", `/chapter/?id=${habit.id}`, "Kilometres per week");
    await look("settings", "/settings/", "Export everything");
    const { entries } = await call(`/day?day=${y}`);
    await look("entry", `/entry/?id=${entries.find((e) => e.title === "Lunch").id}`, "Around this");
  }

  const themed = await open(sizes.desktop), shade = () => themed.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await themed.goto(`${base}/settings/`);
  await themed.getByRole("button", { name: "Dark" }).click();
  assert.equal(await shade(), "rgb(18, 19, 23)");
  await themed.goto(`${base}/chapters/`);
  assert.equal(await shade(), "rgb(18, 19, 23)", "the choice survives a new page");
  await themed.goto(`${base}/settings/`);
  await themed.getByRole("button", { name: "Auto" }).click();
  assert.equal(await shade(), "rgb(245, 245, 242)");

  const page = await open({ ...sizes.phone, colorScheme: process.env.DARK ? "dark" : "light" });
  await page.goto(`${base}/`);
  await page.getByRole("button", { name: /What did you do/ }).click();
  await page.getByLabel("What did you do?").fill("Lunch at corner cafe with asha 1 to 2 pm yesterday, had the soup");
  await page.getByText("Here’s what I understood").waitFor();
  await page.waitForFunction(() => document.querySelector('[aria-label="Where"]')?.value === "Corner Cafe, Pune");
  assert.equal(await page.getByRole("button", { name: "Yesterday" }).getAttribute("aria-pressed"), "true");
  assert.equal(await page.getByLabel("With", { exact: true }).inputValue(), "Asha");
  assert.equal(await page.getByLabel("Start time").inputValue(), "13:00");
  assert.deepEqual(await page.evaluate(faint), [], "quick add has text that is hard to read");
  if (shots) await page.screenshot({ path: path.join(shots, process.env.DARK ? "phone-dark-quickadd.png" : "phone-quickadd.png") });
  await page.getByLabel("What", { exact: true }).fill("Team lunch");
  await page.getByLabel("With", { exact: true }).fill("Asha, Dev");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(/^Saved: Team lunch/).waitFor();
  let saved = (await call(`/day?day=${y}`)).entries.find((e) => e.title === "Team lunch");
  assert.deepEqual([saved.people, saved.foods, saved.start_min, saved.end_min], [["Asha", "Dev"], ["Soup"], 780, 840]);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.waitForTimeout(400);
  assert.ok(!(await call(`/day?day=${y}`)).entries.some((e) => e.title === "Team lunch"), "undo removes it");

  await page.goto(`${base}/?day=${y}`);
  await page.getByRole("button", { name: "It happened" }).click();
  await page.getByText("Logged Dinner").waitFor();
  const dinner = (await call(`/day?day=${y}`)).entries.find((e) => e.title === "Dinner");
  assert.equal(dinner.status, "happened");
  await page.goto(`${base}/entry/?id=${dinner.id}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("End time").fill("00:30");
  await page.getByLabel("Note", { exact: true }).fill("Great evening");
  await page.getByRole("button", { name: "+ Add field" }).click();
  await page.getByLabel("Field name").fill("Rating"); await page.getByLabel("Value of Rating").fill("5 / 5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" }); // closes only once the save went through
  await page.locator("main").getByText("Great evening").waitFor();
  const { entry } = await call(`/entries/${dinner.id}`);
  assert.deepEqual([entry.end_min, entry.fields.Rating], [1470, "5 / 5"]);

  await page.goto(`${base}/`);
  await page.getByRole("button", { name: /What did you do/ }).click();
  await page.getByLabel("What did you do?").fill("Goa 10–15 Mar with Dev");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("heading", { name: "Goa" }).waitFor();
  assert.deepEqual(problems, [], "browser errors");
  console.log("smoke: all good");
} finally { await browser.close(); server.kill(); }

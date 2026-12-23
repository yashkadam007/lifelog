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
  const { today, now_min } = await call("/status");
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
  await call("/chapters", "POST", { title: "Lake trip", type: "trip", start_day: day(-200), end_day: day(-195), people: ["Noor"], place: "Bluewater, Norland" });
  await call("/chapters", "POST", { title: "Far north", type: "trip", start_day: day(30), end_day: day(36), people: ["Noor", "Ravi"], place: "Farland" });

  await call("/tasks", "POST", [{ title: "Change bike oil", day: today }, { title: "Get painting framed" }, { title: "Renew passport", day: day(9) }, { title: "Return library books", day: day(-2) }]);
  await call("/entries", "POST", [
    { title: "Going out", day: today, category: "outings", status: "ongoing", start_min: Math.max(0, now_min - 40) },
    { title: "Tea", day: day(-90), category: "food", place: "Hill Station, Upland", people: ["Kim"], foods: ["Ginger tea"], start_min: 600, end_min: 660 },
    { title: "Walk", day: day(-100), place: "Hill Station, Upland", people: ["Kim", "Dev"] },
  ]);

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
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - screen.width);
      assert.ok(wide <= 0, `${size} ${name} scrolls sideways by ${wide}px`);
      assert.deepEqual(await page.evaluate(faint), [], `${size} ${name} has text that is hard to read`);
      if (shots) await page.screenshot({ path: path.join(shots, `${size}-${name}.png`) });
    };
    await look("day", `/?day=${y}`, "Morning run");
    await look("week", `/week/?day=${y}`, "Winter break in Pune");
    await look("month", `/month/?day=${y}`, "Winter break in Pune");
    await look("chapters", "/chapters/", "Half marathon");
    await look("trip", `/chapter/?id=${trip.id}`, "logged over");
    await look("habit", `/chapter/?id=${habit.id}`, "What counts");
    await look("settings", "/settings/", "Every entry in one file");
    const { entries } = await call(`/day?day=${y}`);
    await look("today", "/", "Going out");
    await look("todo", "/todo/", "Get painting framed");
    await look("search", "/search/?q=runs%20over%206%20km", "Looking for");
    await look("trip-search", "/search/?q=Bluewater", "Lake trip");
    assert.equal(await page.getByText("Nothing found").count(), 0);
    await look("year", "/year/", "Where the time went");
    if (day(-200).slice(0, 4) === today.slice(0, 4)) {
      const lake = (await page.locator(".mo a[aria-label$='on a trip']").evaluateAll((all) => all.map((a) => new URL(a.href).searchParams.get("day")))).filter((d) => d <= day(-190));
      assert.deepEqual(lake, [-200, -199, -198, -197, -196, -195].map(day), "a six-day trip covers six days");
      await page.getByRole("link", { name: /Noor/ }).getByText("6 trip days").waitFor();
    }
    await page.getByRole("button", { name: /^Exercise/ }).click();
    await page.getByRole("heading", { name: "Days with Exercise" }).waitFor();
    await look("alltime", "/year/?year=all", "Where the time went");
    await look("people", "/people/", "Mention someone when you log");
    await look("person", "/person/?id=dev", "What you do together");
    await look("person-trips", "/person/?id=noor", "Nothing logged together outside the trips");
    await look("atlas", "/atlas/", "Upland");
    await look("place-trips", `/place/?id=${(await call("/atlas")).places.find((c) => c.place.name === "Norland").place.id}`, "Trips here");
    await look("place", `/place/?id=${(await call("/atlas")).places.find((c) => c.place.name === "Pune").place.id}`, "Inside Pune");
    await look("more", "/more/", "Every day and where the time went");
    await look("entry", `/entry/?id=${entries.find((e) => e.title === "Lunch").id}`, "Around it");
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
  await page.getByRole("button", { name: "Log something" }).first().click();
  await page.getByLabel("What did you do?").fill("Lunch at corner cafe with asha 1 to 2 pm yesterday, had the soup");
  const chip = (on, name) => on.locator(".got").getByRole("button", { name });
  await chip(page, "Place: Corner Cafe, Pune").waitFor();
  await chip(page, "Day: Yesterday").waitFor();
  await chip(page, "People: Asha").waitFor();
  await chip(page, "Time: 1:00 – 2:00 PM").waitFor();
  assert.deepEqual(await page.evaluate(faint), [], "quick add has text that is hard to read");
  if (shots) await page.screenshot({ path: path.join(shots, process.env.DARK ? "phone-dark-quickadd.png" : "phone-quickadd.png") });
  await chip(page, /^What: Lunch/).click();
  await page.getByLabel("What", { exact: true }).fill("Team lunch");
  await chip(page, "People: Asha").click();
  await page.getByLabel("With", { exact: true }).fill("Asha, Dev");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText(/^Saved: Team lunch/).waitFor();
  let saved = (await call(`/day?day=${y}`)).entries.find((e) => e.title === "Team lunch");
  assert.deepEqual([saved.people, saved.foods, saved.start_min, saved.end_min], [["Asha", "Dev"], ["Soup"], 780, 840]);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.waitForTimeout(400);
  assert.ok(!(await call(`/day?day=${y}`)).entries.some((e) => e.title === "Team lunch"), "undo removes it");

  await page.goto(`${base}/?day=${y}`);
  await page.getByRole("button", { name: "It happened" }).first().click();
  await page.getByText("Logged Dinner").waitFor();
  const dinner = (await call(`/day?day=${y}`)).entries.find((e) => e.title === "Dinner");
  assert.equal(dinner.status, "happened");
  await page.goto(`${base}/entry/?id=${dinner.id}`);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("End time").fill("00:30");
  await page.getByRole("dialog").getByLabel("Note", { exact: true }).fill("Great evening");
  await page.getByRole("button", { name: "+ Add field" }).click();
  await page.getByLabel("Field name").fill("Rating"); await page.getByLabel("Value of Rating").fill("5 / 5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" }); // closes only once the save went through
  await page.locator("main").getByText("Great evening").waitFor();
  const { entry } = await call(`/entries/${dinner.id}`);
  assert.deepEqual([entry.end_min, entry.fields.Rating], [1470, "5 / 5"]);

  await page.goto(`${base}/`);
  await page.getByRole("button", { name: "Log something" }).first().click();
  await page.getByLabel("What did you do?").fill("went to Goa from 10–15 Mar with Dev, Panaji then Palolem");
  await page.getByText("year guessed").waitFor();
  const began = await page.getByLabel("Chapter starts").inputValue(), year = Number(began.slice(0, 4)) - 1;
  assert.ok(began <= today, "a trip in the past tense is in the past");
  assert.equal(await page.getByLabel("Chapter place").inputValue(), "Goa");
  assert.deepEqual(await page.evaluate(faint), [], "the chapter preview has text that is hard to read");
  if (shots) await page.screenshot({ path: path.join(shots, process.env.DARK ? "phone-dark-chapter.png" : "phone-chapter.png") });
  await page.getByLabel("Chapter starts").fill(`${year}-03-10`);
  assert.equal(await page.getByLabel("Chapter ends").inputValue(), `${year}-03-15`, "the end follows the start");
  assert.equal(await page.getByText("year guessed").count(), 0);
  await page.getByLabel("Chapter ends").fill(`${year}-03-09`);
  assert.ok(await page.getByRole("button", { name: "Create" }).isDisabled(), "a trip can't end before it starts");
  await page.getByLabel("Chapter ends").fill(`${year}-03-16`);
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("heading", { name: "Goa" }).waitFor();
  const goa = (await call("/chapters")).chapters.find((c) => c.chapter.title === "Goa");
  assert.deepEqual([goa.chapter.start_day, goa.chapter.end_day], [`${year}-03-10`, `${year}-03-16`]);
  assert.deepEqual(goa.children.map((c) => [c.title, c.end_day]).sort(), [["Palolem", `${year}-03-16`], ["Panaji", `${year}-03-13`]]);
  assert.deepEqual(goa.children.map((c) => c.place.path.join(", ")).sort(), ["Palolem, Goa", "Panaji, Goa"]);
  await page.goto(`${base}/people/`);
  await page.getByRole("link", { name: /Noor/ }).getByText("6 trip days").waitFor();
  await page.getByRole("link", { name: /Ravi/ }).getByText("In 30 days, Far north").waitFor();
  await page.goto(`${base}/atlas/`);
  await page.locator(".pr", { has: page.getByText("Goa", { exact: true }) }).getByText("1 trip, 7 days").waitFor();
  assert.equal(await page.getByText("Farland").count(), 0, "a trip still to come isn't a place visited");

  // Starting now and finishing later, with the details inside.
  const phone = page, say = async (label, text) => { await phone.locator(".nav .add").click(); await phone.getByLabel(label).fill(text); };
  await phone.goto(`${base}/`);
  await phone.getByRole("button", { name: "I’m back" }).click();
  await phone.getByLabel("What happened?").fill("dinner with Asha at Old Mill");
  await chip(phone, "Place: Old Mill, Pune").waitFor();
  assert.ok(await phone.getByLabel("Ended").inputValue(), "now is suggested as the end");
  assert.deepEqual(await phone.evaluate(faint), [], "finishing has text that is hard to read");
  if (shots) await phone.screenshot({ path: path.join(shots, process.env.DARK ? "phone-dark-finish.png" : "phone-finish.png") });
  await phone.getByRole("button", { name: "Save", exact: true }).click();
  await phone.getByText(/^Saved: Going out/).waitFor();
  let now = await call("/day");
  assert.equal(now.ongoing.length, 0);
  const outing = now.entries.find((e) => e.title === "Going out");
  assert.equal((await call(`/entries/${outing.id}`)).inside[0].title, "Dinner");
  await phone.getByRole("button", { name: "Undo" }).click();
  await phone.getByRole("button", { name: "I’m back" }).waitFor();
  now = await call("/day");
  assert.deepEqual([now.ongoing[0].end_min, now.ongoing[0].people, now.entries.some((e) => e.title === "Dinner" && e.parent_id)], [null, [], false]);
  await say("What did you do?", "I'm back, had soup with Dev");
  await phone.getByText("This isn’t about “Going out”").waitFor();
  await phone.getByRole("button", { name: "I don’t remember" }).click();
  await phone.getByRole("button", { name: "Save", exact: true }).click();
  await phone.getByText(/^Saved: Going out/).waitFor();
  assert.equal((await call("/day")).entries.find((e) => e.id === outing.id).end_min, null);

  // A chore becomes a to-do, gets a day later, and is logged when it is done.
  await phone.goto(`${base}/`);
  await say("What did you do?", "fix the kitchen tap");
  await phone.getByLabel("To do", { exact: true }).waitFor();
  await phone.getByRole("button", { name: "Save", exact: true }).click();
  await phone.getByText(/^Saved: to do: Fix the kitchen tap/).waitFor();
  await phone.goto(base + "/");
  await phone.getByLabel("New to-do").fill("Water the plants");
  await phone.getByRole("button", { name: "Add", exact: true }).click();
  await phone.getByText("Added Water the plants to your list, with no day").waitFor();
  assert.equal(await phone.getByRole("checkbox", { name: "Done: Water the plants" }).count(), 0);
  await phone.getByLabel("New to-do").fill("Sweep the yard today");
  await phone.getByRole("button", { name: "Add", exact: true }).click();
  await phone.locator(".day-todo").getByRole("checkbox", { name: "Done: Sweep the yard" }).waitFor();
  await phone.locator(".nav .add").click();
  await phone.getByRole("button", { name: "To-do", exact: true }).click();
  await phone.getByLabel("What do you need to do?").fill("Dinner booking at Old Mill tomorrow");
  await phone.waitForFunction(() => document.querySelector("input[aria-label='To do']")?.value.startsWith("Dinner booking"));
  if (shots) await phone.screenshot({ path: path.join(shots, "phone-add-todo.png") });
  await phone.getByRole("button", { name: "Save", exact: true }).click();
  await phone.getByText(/^Saved: to do: Dinner booking/).waitFor();
  const added = (await call("/tasks")).open;
  assert.equal(added.find((t) => t.title === "Water the plants").day, null);
  assert.equal(added.find((t) => t.title === "Sweep the yard").day, today);
  assert.equal(added.find((t) => t.title.startsWith("Dinner booking")).day, day(1));
  if (shots) await phone.screenshot({ path: path.join(shots, "phone-today-todo.png"), fullPage: true });
  await phone.locator(".nav .add").click();
  await phone.getByLabel("What did you do?").fill("change bike oil");
  await phone.locator("input[aria-label='To do']").waitFor();
  await phone.getByRole("button", { name: "Log", exact: true }).click();
  await phone.locator(".got").getByRole("button", { name: /^What: Change bike oil/i }).waitFor();
  await phone.getByRole("button", { name: "Cancel", exact: true }).click();
  for (const t of added.filter((t) => /^(Water the plants|Sweep the yard|Dinner booking)/.test(t.title))) await call(`/tasks/${t.id}`, "DELETE");
  await phone.goto(base + "/todo/");
  await phone.getByLabel("New to-do").fill("buy stamps tomorrow");
  await phone.getByRole("button", { name: "Add", exact: true }).click();
  await phone.getByText("Buy stamps").waitFor();
  assert.equal((await call("/tasks")).open.find((t) => t.title === "Buy stamps").day, day(1));
  await phone.getByRole("button", { name: /^Fix the kitchen tap/ }).click();
  assert.deepEqual(await phone.evaluate(faint), [], "an open to-do has text that is hard to read");
  if (shots) await phone.screenshot({ path: path.join(shots, process.env.DARK ? "phone-dark-schedule.png" : "phone-schedule.png") });
  await phone.locator(".edit").getByRole("button", { name: "Sunday" }).click();
  await phone.getByText(/^Fix the kitchen tap: /).waitFor();
  const sunday = (await call("/tasks")).open.find((t) => t.title === "Fix the kitchen tap").day;
  assert.equal(new Date(sunday).getUTCDay(), 0);
  await phone.goto(`${base}/?day=${sunday}`);
  await phone.getByText("Fix the kitchen tap").waitFor();
  await phone.goto(`${base}/`);
  await phone.getByLabel("Add from your list").selectOption({ label: "Get painting framed" });
  await phone.getByRole("checkbox", { name: "Done: Get painting framed" }).click();
  await phone.getByRole("button", { name: "It was yesterday" }).click();
  await phone.getByText("Done yesterday: Get painting framed").waitFor();
  assert.ok((await call(`/day?day=${y}`)).entries.some((e) => e.title === "Get painting framed"));
  await phone.getByRole("button", { name: "Undo" }).click();
  await phone.getByLabel("Add from your list").selectOption({ label: "Get painting framed" }).catch(() => {});
  await phone.getByRole("checkbox", { name: "Done: Get painting framed" }).click();
  await phone.getByText("Done today: Get painting framed").waitFor();
  assert.ok((await call("/day")).entries.some((e) => e.title === "Get painting framed"));

  // A reading can be sorted the other way by hand.
  await say("What did you do?", "clean the bike");
  await phone.getByRole("button", { name: "I already did this" }).click();
  await chip(phone, /^What: Clean/).click();
  await phone.getByLabel("Category").selectOption({ label: "Exercise" });
  await phone.getByRole("button", { name: "Save", exact: true }).click();
  await phone.getByText(/^Saved: Clean the bike/).waitFor();

  await phone.goto(`${base}/search/`);
  await phone.getByLabel("Search your life").fill("lunch with asha last year");
  await phone.getByRole("button", { name: /^Remove When/ }).waitFor();
  await phone.getByRole("button", { name: /^Remove With/ }).click();
  await phone.getByRole("button", { name: /^Remove When/ }).click();
  await phone.locator(".lst").getByText("Lunch · Corner Cafe").waitFor();
  await phone.getByRole("button", { name: /^Put back When/ }).click();
  await phone.getByText("Nothing found.").waitFor();

  // Recover a hand-edited draft on the selected date without persisting its contents in the browser.
  await phone.goto(`${base}/?day=${y}`);
  await say("What did you do?", "Changed the bike oil");
  const match=phone.getByLabel("Complete matching to-do");
  const oil=(await call("/tasks")).open.find(t=>t.title==="Change bike oil");
  await match.selectOption(oil.id);
  await chip(phone,"Day: Yesterday").waitFor();
  await chip(phone,/^What:/).click();
  const backed=phone.waitForResponse(r=>r.url().includes("/draft-backup/") && r.request().postData()?.includes("Bike serviced") && r.ok());
  await phone.getByLabel("What",{exact:true}).fill("Bike serviced");
  await backed;
  await phone.reload();
  await phone.getByText(/Draft restored/).waitFor();
  await chip(phone,"What: Bike serviced").waitFor();
  assert.equal(await match.inputValue(),oil.id);
  await phone.getByRole("button",{name:"Save",exact:true}).click();
  await phone.getByText(/Saved: Bike serviced/).waitFor();
  assert.equal((await call("/tasks")).done.find(t=>t.id===oil.id).done_day,y);
  await phone.getByRole("button",{name:"Undo"}).click();
  await phone.waitForFunction(async()=> (await (await fetch("/api/tasks")).json()).open.some(t=>t.title==="Change bike oil"));
  assert.equal(await phone.evaluate(()=>sessionStorage.getItem("lifelog.draft")),null);
  await say("What did you do?", "add Guest to yesterday's dinner");
  await phone.locator(".edit-choice").click();
  await phone.getByRole("button",{name:"Apply"}).click();
  await phone.getByText("Updated Dinner").waitFor();
  assert.ok((await call(`/entries/${dinner.id}`)).entry.people.includes("Guest"));
  await phone.getByRole("button",{name:"Undo"}).click();
  await phone.waitForFunction(async id=>!(await (await fetch(`/api/entries/${id}`)).json()).entry.people.includes("Guest"),dinner.id);
  await phone.getByLabel("Day note").fill("Clear skies");
  await phone.getByText("Saved",{exact:true}).waitFor();
  assert.equal((await call(`/day?day=${y}`)).note,"Clear skies");
  await phone.getByLabel("Day note").fill("Clear skies all day");
  await phone.locator(".days a").first().click(); // leaving saves what was just typed
  await phone.waitForFunction(async d=>(await (await fetch(`/api/day?day=${d}`)).json()).note==="Clear skies all day",y);
  await phone.goto(`${base}/?day=${y}`);
  await phone.getByRole("link",{name:/^Morning run/}).click();
  await phone.getByRole("button",{name:"Highlight"}).click();
  await phone.getByText("Highlighted").waitFor();
  await phone.goto(`${base}/?day=${y}`);
  await phone.getByText("★ Morning run").first().waitFor();
  assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=screen.width),"the day fits on a phone");
  await phone.locator(".g").getByRole("button",{name:"Skip"}).first().click();
  await phone.getByRole("button",{name:"Ask again"}).waitFor();
  await phone.goto(base+"/");
  await say("What did you do?", "Remind me Sunday at 10 am");
  await phone.getByText(/No push notification scheduled/).waitFor();
  assert.equal(await phone.getByLabel("Reminder time").inputValue(),"10:00");
  await phone.getByRole("button",{name:"Cancel",exact:true}).click();
  await call("/tasks","POST",[{title:"Test reminder",reminder_day:y,reminder_min:600}]);
  await phone.reload();
  await phone.getByRole("heading",{name:"Reminders due"}).waitFor();
  await phone.getByRole("button",{name:"Next month"}).click();
  await phone.getByText(/Reminder moved/).waitFor();
  assert.equal((await call("/tasks")).due.length,0);

  // Exercise the planning release against real browser state and the same local database.
  const swipe = async (target, left) => {
    await target.evaluate((node, left) => {
      const point = x => new Touch({identifier:1, target:node, clientX:x, clientY:200});
      node.dispatchEvent(new TouchEvent("touchstart",{bubbles:true,touches:[point(left?260:90)]}));
      node.dispatchEvent(new TouchEvent("touchend",{bubbles:true,changedTouches:[point(left?90:260)]}));
    },left);
  };
  for (const [screen, options] of Object.entries(sizes)) {
    const p = await open(options);
    p.setDefaultTimeout(5000);
    const fits = async name => {
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=screen.width),`${screen} ${name} overflows`);
      assert.deepEqual(await p.evaluate(faint),[],`${screen} ${name} contrast`);
      if (shots) await p.screenshot({path:path.join(shots,`${screen}-new-${name.replace(" ","-")}.png`),fullPage:true});
    };
    const label = `Sort papers ${screen}`;
    const target = day(10+Object.keys(sizes).indexOf(screen));
    const [chore,prior] = await call("/tasks","POST",[{title:label},{title:`Prepare ${screen}`}]);
    const small = screen.startsWith("phone");
    await p.goto(`${base}/todo/`);
    const row = p.locator(".tk").filter({has:p.getByRole("checkbox",{name:`Done: ${label}`})});
    await swipe(row,true);
    await row.getByRole("button",{name:"45 min"}).click();
    await row.getByRole("button",{name:"Category",exact:true}).click();
    await row.getByRole("button",{name:"Learning"}).click();
    await row.getByRole("button",{name:"Steps",exact:true}).click();
    await row.getByLabel("New step").fill("File receipts");
    await row.getByRole("button",{name:"Add step"}).click();
    await row.getByText("0 of 1 steps").waitFor();
    await row.getByRole("button",{name:"Waits for",exact:true}).click();
    await row.getByLabel("Waits for").selectOption(prior.id);
    await row.getByText(`Waits for ${prior.title}`,{exact:false}).first().waitFor();
    await fits("task details");
    await row.getByRole("checkbox",{name:`Done: ${label}`}).click();
    await p.getByText(`1 step left on ${label}`).waitFor();
    await row.getByRole("button",{name:"Reminder",exact:true}).click();
    await row.getByLabel("Reminder day").fill(day(40));
    await row.getByRole("button",{name:"Save reminder"}).click();
    await row.getByText(/Reminder .*9:00 AM/).first().waitFor();
    await row.getByRole("button",{name:"Someday"}).click();
    await p.getByText("Moved to Someday, without its reminder").waitFor();
    await p.getByRole("button",{name:"Undo"}).click();
    await row.getByText(/Reminder .*9:00 AM/).first().waitFor();
    await row.locator(".what").click();
    await row.getByRole("button",{name:"Someday"}).click();
    await p.getByText("Moved to Someday, without its reminder").waitFor();
    assert.equal((await call("/tasks")).open.find(t=>t.id===chore.id).someday,true);
    await row.locator(".what").click();
    await row.getByRole("button",{name:"Back to my list"}).click();
    await p.getByText("Back on your list").waitFor();
    await call(`/tasks/${prior.id}/done`,"POST");
    await p.goto(`${base}/todo/?plan=${target}`);
    const fit = p.locator(".fit button").filter({hasText:label});
    await fit.waitFor();
    await fits("planner");
    assert.equal((await call("/tasks")).open.find(t=>t.id===chore.id).day,null);
    await p.getByLabel("Start at").fill("09:30");
    await fit.click();
    await p.getByText(/at 9:30 AM$/).waitFor();
    assert.deepEqual((await call(`/planner?day=${target}`)).reserved.map(t=>[t.id,t.planned_min]),[[chore.id,570]]);
    await p.getByRole("button",{name:"Undo"}).click();
    await fit.first().waitFor();
    assert.equal((await call("/tasks")).open.find(t=>t.id===chore.id).day,null);
    await fit.first().click();
    await p.getByRole("button",{name:"Remove time"}).click();
    await p.getByText(/is still on .* with no set time/).waitFor();
    const freed = (await call("/tasks")).open.find(t=>t.id===chore.id);
    assert.deepEqual([freed.day,freed.planned_min],[target,null]);
    await p.goto(`${base}/search/?q=What%20can%20I%20get%20done%20in%20two%20hours%20on%20Sunday`);
    await p.getByText("Showing what fits in 2 h.").waitFor();
    await p.locator(".ans").getByText(/free/).waitFor();
    await p.goto(`${base}/search/?q=How%20often%20did%20I%20run%20yesterday`);
    await p.locator(".ans").getByText(/^1 time/).waitFor();
    await p.getByLabel("Follow-up question").fill("What about today?");
    await p.getByRole("button",{name:"Ask",exact:true}).click();
    await p.locator(".ans").getByText(/Never|0 times/).waitFor();
    await fits("answer");
    await p.goto(`${base}/week/?day=${y}`);
    await p.getByRole("heading",{name:"Where the week went"}).waitFor();
    await p.locator(".review3").getByText("Morning run",{exact:false}).first().waitFor();
    await fits("weekly review");
    await p.goto(`${base}/entry/?id=${dinner.id}`);
    await p.getByRole("button",{name:"More actions"}).click();
    await p.getByRole("button",{name:"Add to favourites"}).click();
    await p.getByRole("button",{name:"Place"}).click();
    await p.getByRole("button",{name:"Start time"}).click();
    await fits("favourite");
    await p.getByRole("button",{name:"Save favourite"}).click();
    await p.getByText(/^Saved favourite/).waitFor();
    await p.goto(`${base}/?day=${y}`);
    await p.locator(".spine").getByText("Morning run").waitFor();
    await swipe(p.locator(".day-page"),true);
    await p.waitForURL(`${base}/?day=${today}`);
    await p.getByLabel("Pick a date").fill(day(-3));
    await p.waitForURL(`${base}/?day=${day(-3)}`);
    await p.getByText("3 days ago",{exact:false}).first().waitFor();
    if (small) await p.locator(".nav .add").click(); else await p.keyboard.press("Control+k");
    await p.locator("dialog").getByRole("button",{name:/^Dinner/}).first().click();
    await chip(p,/^Time:/).click();
    assert.equal(await p.getByLabel("Start time").inputValue(),"20:00");
    assert.equal(await chip(p,/^People:/).count(),0);
    await fits("composer");
    await p.getByRole("button",{name:"Save",exact:true}).click();
    await p.getByText(/^Saved: Dinner/).waitFor();
    const copied = (await call(`/day?day=${day(-3)}`)).entries.find(e=>e.title==="Dinner");
    assert.deepEqual([copied.place.id,copied.note,copied.end_min,copied.reuse],[dinner.place.id,"",null,null]);
    await call(`/entries/${dinner.id}`,"PATCH",{reuse:null});
    await call(`/entries/${copied.id}`,"DELETE");
    await p.close();
  }

  await phone.clock.install();
  await phone.goto(`${base}/settings/`);
  await phone.getByRole("button", { name: "Add a category" }).click();
  await phone.getByLabel("Name", { exact: true }).fill("Photography"); await phone.getByLabel("Words").fill("camera");
  await phone.getByRole("button", { name: "camera icon" }).click();
  await phone.getByRole("button", { name: "Add category", exact: true }).click();
  await phone.getByRole("button", { name: "Edit Photography" }).click();
  await phone.getByRole("button", { name: "pink", exact: true }).click();
  await phone.waitForFunction(async () => (await (await fetch("/api/status")).json()).categories.some((c) => c.key === "photography" && c.colour === "pink" && c.icon === "camera"));
  await phone.getByRole("button", { name: "Turn on" }).click();
  await phone.getByLabel("New passcode").fill("2468"); await phone.getByLabel("New one again").fill("2468");
  await phone.getByRole("dialog").getByRole("button", { name: "Turn on" }).click();
  await phone.getByRole("button", { name: "Lock now" }).click();
  await phone.getByLabel("Passcode", { exact: true }).fill("1111"); await phone.getByRole("button", { name: "Unlock" }).click();
  await phone.getByText("That's not the passcode.").waitFor();
  assert.equal(await phone.getByRole("heading", { name: "Settings" }).isVisible(), false);
  if (shots) await phone.screenshot({ path: path.join(shots, process.env.DARK ? "phone-dark-lock.png" : "phone-lock.png") });
  await phone.getByLabel("Passcode", { exact: true }).fill("2468"); await phone.getByRole("button", { name: "Unlock" }).click();
  await phone.getByRole("heading", { name: "Settings" }).waitFor();
  assert.ok((await fetch(`${base}/api/day`)).status === 401, "another device has to unlock too");
  await say("What did you do?", "Lunch with Guest");
  await chip(phone,/^What:/).waitFor();
  await phone.clock.fastForward(901000);
  await phone.getByLabel("Passcode",{exact:true}).waitFor();
  assert.equal(await phone.locator("dialog").count(),0);
  await phone.keyboard.press("Control+k");
  assert.equal(await phone.locator("dialog").count(),0);
  // The refusals above are expected, and Chrome logs each one.
  const unexpected = problems.filter((p) => !/status of (401|422)/.test(p));
  assert.deepEqual(unexpected, [], "browser errors");
  console.log("smoke: all good");
} finally { await browser.close(); server.kill(); }

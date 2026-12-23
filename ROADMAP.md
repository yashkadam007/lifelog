# Lifelog roadmap

Lifelog should make three things easy: capture what happened while it's fresh, choose what to do with an open afternoon, and find a memory years later.

The planning release adds a weekend planner, task details, favourites, faster day navigation, answers in Search and a weekly review. [TODO.md](TODO.md) tracks the work still open, including a second backup location and phone push notifications.

**Shared history** `5.06`: Entries and chapters share one log. People, Atlas, Year, Calendar, Search, reviews and visit history use the same records. Home visits count as trips. Future days and overlapping stops add no extra time.

**Training history** `F.04`: Fitlog shows monthly and yearly running distance, longest runs and comparisons. Lifelog reads workout details and distance matches from Fitlog and keeps annotations available offline when Fitlog is unreachable.

**Shipped:** `3A.01`, `3A.02`, `3A.03`, `3A.04`, `3A.05`, `3A.06`, `3A.07`, `3A.08`, `3A.09`, `3A.10`, `3A.11`, `3B.01`, `3B.02`, `3B.03`, `3B.04`, `3B.05`, `3C.01`, `3C.02`, `3C.03`, `3C.04`.

| Stage | What you'll be able to do | Depends on |
| --- | --- | --- |
| [3A](#3a-reliable-records) | Trust the timeline, totals and lock | A second destination for backups |
| [3B](#3b-tasks-and-planning) | Plan a weekend and finish tasks in plain words | HTTPS for push notifications |
| [3C](#3c-everyday-logging) | Correct yesterday and finish today's log quickly | Reliable entry and task matching |
| [4](#4-mobile-access-privacy-and-cost) | Log offline, control AI spending and recover data | DNS access for HTTPS |
| [5](#5-search-and-reviews) | Ask about the past and review a week, month or year | Correct totals and privacy controls |
| [6](#6-imports-places-and-travel) | Bring in older records and revisit trips | Import previews, Google sign-in for Calendar |
| [7](#7-trackers-people-and-wishlists) | Track recurring needs, relationships and things to try | Recurrence, search and place records |

Keep access limited to the owner's Tailscale devices. Keep Fitlog as the source for workout facts. Ask before merging records, scheduling a task or changing a past entry. Use synthetic examples in tests and public project files.

## 3A. Reliable records

These are the 11 gaps found in the review. Each example doubles as a regression test.

| # | Gap | Expected behaviour |
| --- | --- | --- |
| 1 | A manual workout and its Fitlog import both count | Flag a likely match in either order. After confirmation, keep the Fitlog facts and manual notes, people and place. One 15 km run counts as 15 km. Allow two genuinely separate runs. |
| 2 | Logging a completed errand leaves the task open | "Changed the bike oil" offers to close the matching task and link it to the same entry. Declining leaves the task alone. |
| 3 | Ticking a task always records today | Offer "Done yesterday" and a date picker. The completion date and linked entry agree even when the planned day differs. |
| 4 | "I'm back" picks the latest open activity | When more than one activity is open, show titles and start times and let the user choose which to finish. |
| 5 | The local parser treats a return time as a separate activity | "I'm back at 4:30 pm, had coffee" sets the outing's end to 4:30 pm and keeps coffee inside it. Check both parsers and overnight returns. |
| 6 | A companion can inherit the entire outing | Half an hour together during a three-hour outing counts as 30 minutes together. Ask if they were there throughout. Leave unknown durations unknown. |
| 7 | Search treats strict limits as inclusive | "Over 15 km" excludes exactly 15 km. "At least 15 km" includes it. Apply the same distinction to upper limits, durations and filter labels. |
| 8 | Mobile quick add ignores the day on screen | From Yesterday, a new draft defaults to yesterday. An explicit date in the sentence or picker wins. |
| 9 | Reloading loses an unsaved draft | Recover the text and manual corrections after reload or interruption. Clear on save or discard. Respect the app lock. |
| 10 | An idle foreground page stays visible | After 15 minutes idle, cover the current page and any open dialog and require the passcode. Check backgrounding and reopening too. |
| 11 | A reminder time becomes title text | Parse "Remind me Sunday at 10 am" into a task, date and time. Show whether a notification is actually scheduled. Delivery follows in 3B and 4. |

**In parallel:** send encrypted backups to another machine or cloud folder. Warn in Settings when the last successful copy is stale. Restore a copy into an isolated database and verify entries, links and totals before relying on it.

**Ready to move on:** the examples pass with made-up records, including a phone-sized browser run. Replaying a sync or retrying a save leaves the same totals.

## 3B. Tasks and planning

**Weekend example:** On Saturday, open Sunday. See an unscheduled three-hour stretch and a list of errands with estimated durations. Select two and confirm. The third stays undated. Explain which calendars contributed to the suggestion so an empty log isn't mistaken for guaranteed free time.

| Priority | Work |
| --- | --- |
| First | Complete a task through quick add, choose between plausible matches and undo without duplicating or losing the linked entry. Search full completion history, including "When did I last change the oil?" |
| First | Keep the planned day, deadline and reminder separate. Support timed reminders, snoozing until tomorrow, next weekend or next month, and an in-app list of due reminders. Show delivery status when push is unavailable. |
| First | Repeat on a fixed schedule or relative to completion. "Every three months after service" uses the actual service date. Undo and rescheduling must leave just one next occurrence. |
| First | Add estimated duration, free-time suggestions and **Plan my weekend**. Answer "What can I get done in two hours?" Start with logged plans and add Calendar availability in stage 6. |
| Next | Add task categories, subtasks, dependencies and a Someday list. Distinguish a possible future idea from an undated errand the user intends to do. |
| Next | Group errands by nearby places once stage 6 supplies location data. Allow manual grouping without location access. |

**Ready to move on:** capture an undated task, schedule it later, reschedule it, mark it done in plain words the following day, and find one correct record of the work.

## 3C. Everyday logging

- **Follow-ups and edits.** "Actually, I got back at 9:30" or "Add someone to yesterday's dinner" should preview the target and changes. Ask when there are multiple matches. Offer undo.
- **Daily notes and highlights.** Keep a thought about the day without creating an activity or adding time to totals. Star memories worth revisiting.
- **Day-end review.** Show unfinished activities, plans awaiting confirmation, overdue tasks and gaps between entries. Offer to fill, skip or leave a gap alone.
- **Favourite activities.** Let the user pin reusable shortcuts and choose which details carry over. Always show the new day and time before saving.
- **Faster navigation.** Add a compact chronological list alongside the hourly timeline, swipe between days, jump to any date and swipe to complete or reschedule tasks. Keep button alternatives.
- **Travel timezones.** Record local dates and zones when travelling, with a manual override. Keep old entries on their original local day when the user returns home.

**Ready to move on:** review yesterday on a phone, correct an outing, add a note and move one plan to tomorrow without retyping the original entries.

## 4. Mobile access, privacy and cost

Start HTTPS as soon as DNS access is available. It can run in parallel with earlier stages. AI cost controls and private entry mode can also ship independently.

| Area | Work |
| --- | --- |
| HTTPS | Use a DNS challenge with a token scoped to one zone. Automate renewal and certificate reload in the gateway. Verify access from an owned phone and keep the service private. |
| Offline logging | Queue saves locally, show pending and failed items, retry safely and resolve conflicts. Protect local drafts and queued entries when locked. |
| Phone capture | Add voice input, Siri Shortcuts, Home Screen quick actions and sharing links or photos into a draft. Check iOS support and offer a browser fallback where needed. |
| Push reminders | Request permission only when asked. Test delivery, snooze, timezone changes, cancellation and denied permission on an installed iPhone web app. Hide sensitive details in previews by default. |
| Privacy | Offer a local-only mode before typing starts. Keep private text out of Claude requests, including automatic drafts and later reviews. Cover the log when switching apps. |
| AI usage | Show calls, token usage and estimated daily and monthly spending by model. Let the user select Sonnet, Haiku or local rules. Enforce a monthly budget and explain when quick add falls back to rules. |
| Recovery | Restore from Settings with a preview, explicit confirmation and a safety copy. Show backup and sync health, including failures and last success. Keep edit history and allow restoring earlier entry versions. |

**Ready to move on:** save offline, reconnect twice and see one entry. Verify that a private draft and a draft over budget make no external AI calls. Test a restore without risking the live log.

## 5. Search and reviews

### Ask about the past

- Search entries, notes, chapters, people, places, pending tasks and completed tasks together. Include full-text matching, editable filters and saved searches.
- Answer first, last and frequency questions: "When did I first run 10 km?", "When was my last haircut?" and "How often did I eat out this month?"
- Compare periods and show personal records such as longest run, busiest travel month and most visited restaurant.
- Support conversational follow-ups such as "What did I do there the last time?" Link answers to matching records and show the dates and filters used.
- Compute counts, durations and comparisons locally. If enabled, Sonnet can interpret a question. Keep the full history on the server and respect private mode and the AI budget.
- Expand **On this day** into a memories feed. Show related visits, people and activities beside an entry.

**Shipped so far in questions:** first, last, count, day, distance and duration questions; completed to-dos; and follow-ups that keep the earlier filters. Period comparisons, personal records and AI interpretation are still open.

### Look back

| Review | Include |
| --- | --- |
| Weekly | Highlights, activities, time by category, people, unfinished plans and a chance to plan next week |
| Monthly | Trends, new experiences, new places and changes from the previous month |
| Yearly | A personal recap built from selected memories, milestones, chapters and totals |

**Shipped so far in reviews:** the weekly review, a yearly heatmap of every day and time by category for each month. Milestones are still open. Monthly and yearly recaps are still open.

Add an activity heatmap, milestones such as a first marathon or 100th gym session, and a view of which areas received more or less logged time. Show missing coverage and the overlap setting. Keep factual summaries as the default and make AI reflections optional.

**Ready to move on:** a review total opens the underlying records and agrees with Search and Year for the same filters. A sparse month is clearly labelled.

## 6. Imports, places and travel

- **CSV first.** Preview rows, map columns, flag likely duplicates and undo an entire import. Then add one-way Google Calendar import with sign-in, stable event IDs, updates and cancellations. Keep planned events separate from confirmed activity.
- **Attachments.** Add photos, receipts, tickets, documents and links. Include files in backup, restore and export. Accept shared items from the phone.
- **Maps and travel history.** Show an interactive world map and maps for places and trips. Count countries, states, cities and days spent in each city. Build trip itineraries from logged entries.
- **Trip suggestions.** With permission, suggest dates and stops from photo timestamps and location metadata. Preview before creating a chapter.
- **Place details.** Distinguish home, work, hotels, restaurants and attractions. Add ratings, favourite dishes, favourite places and a list of places worth revisiting.
- **Tags.** Tag entries, search by tag and browse tags in Atlas.

**Ready to move on:** importing the same file or calendar again preserves counts. A trip can be reconstructed from its entries, and a restored backup opens its attachments.

## 7. Trackers, people and wishlists

### Reusable templates

Let users define fields once, reuse them on entries, search past values and optionally propose a follow-up task. Start with maintenance. A service record could include date, odometer, service centre, work done, cost and next service date.

| Template | Details to remember |
| --- | --- |
| Maintenance | Service history, repairs, warranties and next service |
| Books | Reading progress, finished books, ratings and recommendations |
| Movies and shows | Watchlist, viewing date, venue, company and rating |
| Health appointments | Visits, checkups and follow-up dates, with local-only capture |
| Learning | Courses, skills, time spent and progress |
| Purchases | Purchase date, price, receipt and warranty expiry |
| Important dates | Renewals, document expiries and anniversaries |
| Bucket list | Experiences to try and the entry that fulfilled each one |

### People and relationships

- Recognise nicknames and aliases. Group people by relationship and support birthdays, anniversaries and optional catch-up reminders.
- Distinguish calls, messages and in-person meetings. Answer "Who haven't I met in the last three months?" without treating a message as a visit.
- Extend person pages with shared trips, meals, activities and time together by month and year. Use private notes for preferences, interests and gift ideas.

### Want to try

Save restaurants, destinations and experiences without scheduling them. When a matching visit is logged, offer to link the memory, mark the item tried and optionally add it to favourites.

**Ready to move on:** create a template without changing code, use it twice, find the previous record and schedule the next task. A wishlist item can become a visit without duplicate places.

## Fitlog companion work

Track these separately from Lifelog releases. Keep workout sync one-way.

1. Publish the workout-type dropdowns after checking the public diff for private data.
2. Move the live app to the public codebase using a tested data migration and rollback plan. Keep private history and data out of the public repository. Verify workout IDs, counts and distance before switching.
3. Finish Fitlog's weekly review. Keep weekly plans simple and leave detailed workout prescriptions optional.

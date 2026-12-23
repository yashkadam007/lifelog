# One timeline for entries and chapters

An entry and a chapter can both answer "When did I last visit this place?" Keeping two sets of history queries led to different answers in Atlas, Search and quick add.

`Log` uses single-table inheritance. `kind` selects the entry or chapter interface. Columns hold shared facts, including local dates and optional times. `log_people` and `log_labels` refer to the same IDs. `details` holds validated metadata: local distance for an entry, type, goal and selection rule for a chapter. `fields` holds the person's own annotations. Keep tasks separate until completion produces or links an entry. `parent_id` records explicit nesting. [Chapter membership](0002-membership-is-derived.md) still follows rules and manual choices.

`services/history.read` selects entries in a date window and chapters that touch it. Calendar can display future records. For historical counts use `History.done`, `History.travel` and `History.summary`. Trips and home visits contribute elapsed dates, clipped to the requested period. A nested stop can describe a new place without adding a second trip to the same place. Place history includes the places around it. The session filters deleted logs from ORM selects. Only trash, restoration, purging and source reconciliation need `include_deleted`.

## Workout boundary

Fitlog reconciles device and manual sessions. Every ten minutes Lifelog reads completed references over a private Unix socket. Local titles, dates, activities, source IDs and timing support the timeline, planner and time reports during an outage. Lifelog keeps annotations and manual choices across syncs. It never writes to Fitlog.

For a view, `services/sync.measurements` sends IDs and optional distance bounds in one read. The response supplies individual measurements, matching IDs and distance for those matches. Search combines the answer with any locally recorded distances. Missing measurements mark results incomplete and block a merge until Fitlog can confirm the workout. Training graphs and comparisons belong in Fitlog.

## Upgrade and rollback

Deploy Fitlog first. Back up both databases with SQLite's backup API, retain the old images and verify `integrity_check` and `foreign_key_check`. Compare the old linked IDs, distances, heart rates and set counts against the workout API before running `0007`. Resolve discrepancies before proceeding. The migration removes the old distance column and the three sync-owned fields from linked entries.

Rehearse on a copy. Compare IDs, parent links, annotations, choices, task links, undo records and source references. Run sync twice and verify counts. Stop writes, make a fresh backup and repeat against production. To roll back, stop the service, preserve the failed database and its WAL separately, restore the pre-upgrade database with its matching image, and verify the old revision before reopening access.

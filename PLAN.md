# Plan: School / Home places

Two exercise plans (School, Home) behind one toggle in Settings. The week, the A/B cycle and the streak are shared. Progress charts and the hub's Me card show only the active place's sessions.

## Decisions (settled with Alan, Dec 14 2026)

- Toggle lives in Settings under "Weekly split". Header line shows the place: "Home · Week of Dec 14 · 0 of 2 done".
- One shared week: a school workout finished this week counts toward "N of 2 done" at home. `completionData`, `appSettings.currentCycle` and `splitHistory` are not touched by a switch.
- Charts are split by place (option a). Sessions with no `place` (everything saved before this, and imported past weeks) count as School.
- Hub Me card shows the place of the most recent real session.
- Home plan loads from the pasted "Home Workout Plan, Winter Break 2026", recorded reps as written.

## How it is stored

Everything stays inside the existing synced `workoutData` key, so there is no Supabase migration and a switch is one write (it cannot half-land in sync).

```
workoutData = {
  upperA: [...], upperB: [...], lowerA: [...], lowerB: [...],   // the active plan, as today
  place: 'home',                                                 // missing = 'school'
  parked: { upperA: [...], upperB: [...], lowerA: [...], lowerB: [...] }   // the other place's plan
}
```

Each finished session in `workoutHistory` gets `place: 'school' | 'home'`.

## Phase 1: data (Risk: High, saved data and sync)

Review: `code-reviewer-deep`, plus `tester` for the switch round trip.

### Task 1.1: switch logic and home plan (opus-worker: a wrong swap overwrites the school plan)

- Files: `lifts.js`, `tests/lifts.test.js`
- `Lifts.HOME_PLAN`: the four home days, 40 exercises, using the exercise fields from `script.js` (`name`, `sets`, `reps`, `rest`, `currentWeight`, `actualReps`, `targetMuscle`, `machinePosition`, `tips`, `increaseWeightBy`, and the defaults for the rest).
- `Lifts.switchPlace(data, place)`: returns new data with the active four days and `parked` swapped and `place` set. First switch to Home with nothing parked uses a copy of `HOME_PLAN`. Switching to the place already active returns the data unchanged. Never mutates its input.
- `Lifts.progress(history, place)`: keeps only entries whose place (missing = school) matches. Without `place` it behaves as today.
- Verify: `node tests/lifts.test.js`. New tests: School to Home to School gives back the identical school plan; Home edits survive a round trip; `HOME_PLAN` set totals are 31, 31, 26, 26; `progress` leaves out the other place's entries and treats untagged entries as School.

### Task 1.2: wire it into the app (sonnet-worker)

- Files: `script.js`
- `addToHistory()` writes `place` on the entry.
- Every `Lifts.progress(workoutHistory)` call passes the active place (the card "Last" line cache in `cardTrendFor` must also reset when the place changes).
- `migrateImportedDataIfLegacy` (`Object.keys(data)` loop at line 401) and any other loop over `workoutData` keys skip `place` and `parked`.
- After a switch, run `linkNameMatchedSyncPairs` once on a freshly loaded home plan so same-name A/B exercises are linked.
- Export already writes the whole `workoutData`, so the parked plan is in every backup. Import of an older backup (no `place`) loads as School.
- Verify: `node tests/lifts.test.js`, then in the browser: finish a home workout, check the history entry has `place: 'home'`, the streak chip and week count still read correctly, and an export contains both plans.

## Phase 2: UI (Risk: Low)

### Task 2.1: toggle and header (sonnet-worker)

- Files: `index.html`, `script.js`, `style.css`
- Settings: a "Place" field with School / Home buttons, same markup and classes as the split control (`seg-btn`). No note text under it.
- Clicking calls `Lifts.switchPlace`, saves with `Sync.save('workoutData', ...)`, re-renders Train and Progress.
- `updateWeekInfo()` puts the place in front of the week line.
- Verify: flip both ways at phone width and at 960px and up (day rail and "This session" panel show the right plan). Run `web-design-guidelines` on the change.

## Phase 3: hub (Risk: Medium, separate repo `../life-os`)

Review: `code-reviewer`.

### Task 3.1: Me card follows the active place (sonnet-worker)

- Files: `../life-os/src/lib/lifts.ts`, `../life-os/src/lib/lifts.test.ts`
- `latestLifts` reads the place of the newest non-imported entry (missing = school) and keeps only that place's entries. `liftsThisWeek` is unchanged (shared week).
- Verify: the hub's existing test run, with a new case for mixed-place history.

## Docs

Update the project `CLAUDE.md` (Data and Progress bullets) when Phase 2 lands.

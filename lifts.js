// ============================================================
// LIFTS: turns what you typed into numbers history can chart
//
// Pure functions only (no DOM, no storage) so they can be tested on
// their own. Used by two places in script.js:
//   - finishing a workout snapshots each done exercise into history
//   - "Import past weeks" turns old weekly exports into history entries
// Both go through the same rules so charts never mix two ways of reading
// the same text.
// ============================================================

(function (root) {
    'use strict';

    // ---------- weight ----------
    // Returns a number, or null when the text needs a human to read it.
    //   "125"                     -> 125
    //   "100/90"                  -> 100   (drop set: first number)
    //   "2x 45 1x 35 per side"    -> 250   (one side summed, then doubled
    //                                       for both sides; bar and machine
    //                                       ignored)
    //   "2x45 + 1x10/25 per side" -> null  (review)
    //   "50 or above 42.5"        -> null  (review)
    //   ""                        -> null  (nothing typed; see isBlank)
    const NUM = '\\d+(?:\\.\\d+)?';
    const PLAIN = new RegExp('^' + NUM + '$');
    const DROP = new RegExp('^(' + NUM + ')(?:/' + NUM + ')+$');
    const PLATE = new RegExp('^(\\d+)x(' + NUM + ')$');
    const PLATES = [2.5, 5, 10, 15, 20, 25, 35, 45, 55, 100];   // lb plate sizes

    function isBlank(text) {
        return text === undefined || text === null || String(text).trim() === '';
    }

    function stripColors(text) {
        // the app's own color markup: *red*text*red*
        return String(text).replace(/\*(red|blue|yellow|orange|green|purple)\*/gi, '');
    }

    function parseWeight(text) {
        if (isBlank(text)) return null;
        let s = stripColors(text).toLowerCase();
        s = s.replace(/(\d)\s*lbs?\b/g, '$1 ').replace(/\blbs?\b/g, ' ');  // units don't matter
        s = s.replace(/\s+/g, ' ').trim();

        // plain number, or a drop set of plain numbers
        const compact = s.replace(/\s+/g, '');
        if (PLAIN.test(compact)) return Number(compact);
        const drop = compact.match(DROP);
        if (drop) return Number(drop[1]);

        // "85 or 80", "47.5? after 42.5": two candidates, take the lower
        const either = s.match(/^(\d+(?:\.\d+)?)\??\s+(?:or|after)\b.*?(\d+(?:\.\d+)?)\s*$/);
        if (either) return Math.min(Number(either[1]), Number(either[2]));
        // "47.5 (one above 50)": leading number wins
        const note = s.match(/^(\d+(?:\.\d+)?)\s*\([^)]*\)\s*$/);
        if (note) return Number(note[1]);

        // Plate loading only when it says "per side" / "each side" - "2x45"
        // alone could mean two 45 lb dumbbells. Anything that could also be
        // sets x reps goes to review: a wrong number is worse than none.
        if (!/\b(per|each|a|one)\s+side\b/.test(s)) return null;
        s = s.replace(/(\d+x\s*\d+(?:\.\d+)?)\/\d+(?:\.\d+)?/g, '$1');   // "1x10/25": first, like drop sets
        if (s.indexOf('/') !== -1) return null;

        let rest = s
            .replace(/\b(per|each|a|one)\s+side\b/g, ' ')
            .replace(/\b(plus|and|on|the|bar|barbell|machine|sled)\b/g, ' ')
            .replace(/[+,&:;]/g, ' ')
            .replace(/(\d)\s*x\s*(\d)/g, '$1x$2')  // "2x 45" -> "2x45"
            .replace(/\s+/g, ' ')
            .trim();
        if (rest === '') return null;
        const toks = rest.split(' ');

        // "45 per side": a lone number is the load on one side
        if (toks.length === 1 && PLAIN.test(toks[0])) return Number(toks[0]) * 2;

        let total = 0;
        for (const tok of toks) {
            const plate = tok.match(PLATE);
            if (!plate) return null;                         // bare number mixed with plates, words: review
            const count = Number(plate[1]);
            const kg = Number(plate[2]);
            if (count < 1 || count > 4) return null;         // "3x10" smells like sets x reps
            if (PLATES.indexOf(kg) === -1) return null;      // not a plate size: "3x8"
            total += count * kg;
        }
        // one "3x10"-style token on its own is too close to sets x reps
        // (3x45 or 4x2.5 per side are clearly plates; 3x5/3x10/3x15 aren't)
        if (toks.length === 1) {
            const only = toks[0].match(PLATE);
            if (Number(only[1]) >= 3 && [5, 10, 15].indexOf(Number(only[2])) !== -1) return null;
        }
        // both sides; float noise from 2.5 plates
        return Math.round(total * 2 * 100) / 100;
    }

    // Sessions saved before per-side weights counted both sides hold the
    // one-side number. Doubles those in place; returns how many changed.
    // Safe to run every load: a fixed row already equals parseWeight.
    function fixPerSideWeights(history) {
        let changed = 0;
        (history || []).forEach(function (h) {
            (h && h.exercises || []).forEach(function (e) {
                if (!e || e.weightFixed || typeof e.weight !== 'number' || !e.weightRaw) return;
                const now = parseWeight(e.weightRaw);
                if (now !== null && e.weight > 0 && now === e.weight * 2) { e.weight = now; changed++; }
            });
        });
        return changed;
    }

    // ---------- names ----------
    // Lifts with two names map to one key. "Other ..." exercises are never
    // folded into anything; they keep their own key.
    const ALIASES = {
        'dumbbell incline bench press': 'incline dumbbell press'
    };

    function liftKey(name) {
        const n = stripColors(name || '')
            .toLowerCase()
            .replace(/[^a-z0-9 ]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return ALIASES[n] || n;
    }

    // ---------- reps ----------
    // currentReps is the max you're working at; actualReps is the optional
    // "got 7-6-6" note when you fell short. What you did = the note if there
    // is one, otherwise the max.
    function repsDone(exercise) {
        if (!isBlank(exercise.actualReps)) return String(exercise.actualReps).trim();
        if (!isBlank(exercise.currentReps)) return String(exercise.currentReps).trim();
        return '';
    }

    // one history row for one exercise. Raw text always kept, so a failed
    // parse never loses what was typed.
    function snapshotExercise(exercise, day) {
        const weightRaw = isBlank(exercise.currentWeight) ? '' : String(exercise.currentWeight).trim();
        return {
            name: exercise.name || '',
            lift: liftKey(exercise.name),
            day: day,
            weightRaw: weightRaw,
            weight: parseWeight(weightRaw),
            reps: repsDone(exercise),
            maxReps: isBlank(exercise.currentReps) ? '' : String(exercise.currentReps).trim(),
            sets: isBlank(exercise.sets) ? '' : String(exercise.sets).trim()
        };
    }

    // finishing a workout: snapshot what you checked off. If nothing is
    // checked (forgot to tick), take the whole day rather than nothing.
    // Alternatives ("A or B") check off together, so both read as done.
    // The one you actually tapped carries didThis: true; when a group has
    // one, the others in that group are left out. A group checked before
    // didThis existed keeps every member.
    function snapshotDay(exercises, day) {
        const list = Array.isArray(exercises) ? exercises : [];
        const tapped = {};
        list.forEach(function (e) {
            if (e && e.done === true && e.altGroup && e.didThis === true) tapped[e.altGroup] = true;
        });
        const done = list.filter(function (e) {
            if (!e || e.done !== true) return false;
            if (e.altGroup && tapped[e.altGroup]) return e.didThis === true;
            return true;
        });
        const chosen = done.length ? done : list;
        return chosen
            .filter(function (e) { return e && !isBlank(e.name); })
            .map(function (e) { return snapshotExercise(e, day); });
    }

    // ---------- importing an old weekly export ----------
    const DAYS = ['upperA', 'lowerA', 'upperB', 'lowerB'];

    function localDay(d) {
        const p = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }

    // date for an export, 'YYYY-MM-DD' (local) or null.
    // The export names files by the UTC date, so a Sunday-evening export
    // in Central time is named Monday and would land in the next week.
    // When the newest workout in the file is on the filename's day or the
    // day before, that local day is the real one. Otherwise the filename.
    function exportDate(fileName, data) {
        const hist = data && Array.isArray(data.workoutHistory) ? data.workoutHistory : [];
        let newest = null;
        hist.forEach(function (h) {
            const t = h && h.date ? new Date(h.date) : null;
            if (t && !isNaN(t) && (!newest || t > newest)) newest = t;
        });
        const m = String(fileName || '').match(/(\d{4})-(\d{2})-(\d{2})/);
        if (!m) return newest ? localDay(newest) : null;

        const named = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        if (newest) {
            const last = localDay(newest);
            const before = new Date(named); before.setDate(before.getDate() - 1);
            if (last === localDay(named) || last === localDay(before)) return last;
        }
        return localDay(named);
    }

    // Reads one export. Returns { date, rows, review } where review is the
    // subset of rows whose weight could not be read. Throws on a file that
    // isn't a workout export at all.
    function readExport(fileName, data) {
        const wd = data && data.workoutData;
        if (!wd || !DAYS.some(function (d) { return Array.isArray(wd[d]); })) {
            throw new Error('not a workout export (no workoutData)');
        }
        const date = exportDate(fileName, data);
        if (!date) throw new Error('no date in the file name or history');

        const rows = [];
        const seen = {};
        DAYS.forEach(function (day) {
            (wd[day] || []).forEach(function (e) {
                if (!e || isBlank(e.name)) return;
                if (isBlank(e.currentWeight) && isBlank(e.currentReps) && isBlank(e.actualReps)) return;
                const row = snapshotExercise(e, day);
                // Synced A/B copies of one lift are the same data point:
                // keep one. Same name with different numbers is two real
                // data points (different days), so both stay.
                const sig = row.lift + '|' + row.weightRaw + '|' + row.reps;
                if (seen[sig]) return;
                seen[sig] = true;
                rows.push(row);
            });
        });
        const review = rows.filter(function (r) { return r.weightRaw !== '' && r.weight === null; });
        return { date: date, rows: rows, review: review, place: placeOf(wd) };
    }

    // history entry for one imported week. Noon local so a timezone shift
    // never moves it to the neighboring day.
    function importEntry(fileName, parsed) {
        const parts = parsed.date.split('-').map(Number);
        const when = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
        return {
            date: when.toISOString(),
            workout: null,
            imported: true,
            source: String(fileName || ''),
            place: parsed.place === 'home' ? 'home' : 'school',
            exercises: parsed.rows
        };
    }

    // Adds imported entries to history without touching real ones. One
    // imported entry per date: importing the same week again replaces it,
    // so re-running an import never doubles anything. Returns a new array,
    // newest first.
    function mergeImports(history, entries) {
        const dayOf = function (iso) {
            const d = new Date(iso);
            return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
        };
        const incoming = {};
        entries.forEach(function (e) { incoming[dayOf(e.date)] = e; });
        const kept = (history || []).filter(function (h) {
            return !(h && h.imported === true && incoming[dayOf(h.date)]);
        });
        const merged = kept.concat(Object.keys(incoming).map(function (k) { return incoming[k]; }));
        // stable sort keeps the existing order of same-time entries
        return merged
            .map(function (h, i) { return { h: h, i: i, t: new Date(h.date).getTime() }; })
            .sort(function (a, b) { return (b.t - a.t) || (a.i - b.i); })
            .map(function (x) { return x.h; });
    }

    // Real sessions only. Streaks, the calendar and month counts read this,
    // so imported weeks never count as workouts you did.
    function realWorkouts(history) {
        return (history || []).filter(function (h) { return h && h.imported !== true; });
    }

    // Which part of the list a lift shows under. Core is told from the name
    // (the app has no muscle tags); otherwise the workout day it was done on.
    const CORE = /crunch|woodchop|knee raise|leg raise|plank|sit ?up|russian twist|roll ?out|\bab\b|\babs\b|oblique|pallof/i;
    function groupOf(name, workout) {
        if (CORE.test(name || '')) return 'core';
        if (/^upper/i.test(workout || '')) return 'upper';
        if (/^lower/i.test(workout || '')) return 'lower';
        return 'other';
    }

    // ---------- progress over time ----------
    // One line per lift, built from every saved workout and imported week:
    // each point is the weight on one day (the heaviest, if a lift shows up
    // twice that day). Rows whose weight never parsed to a number are left
    // out; their raw text is still in history. Lifts come back most recently
    // done first.
    //   { lift, name, points: [{ day, weight, weightRaw, reps, imported }],
    //     first, last, best, change }      change = last weight - first weight
    // With a place ('school' or 'home'), only that place's sessions count.
    function progress(history, place) {
        const byLift = {};
        (history || []).forEach(function (h) {
            if (!h || !Array.isArray(h.exercises)) return;
            if (place && placeOf(h) !== place) return;
            const when = new Date(h.date);
            if (isNaN(when.getTime())) return;
            const day = localDay(when);
            h.exercises.forEach(function (e) {
                if (!e || typeof e.weight !== 'number' || !isFinite(e.weight)) return;
                const key = e.lift || liftKey(e.name);
                if (!key) return;
                const lift = byLift[key] || (byLift[key] = { lift: key, name: '', days: {} });
                const prev = lift.days[day];
                if (!prev || e.weight > prev.weight) {
                    lift.days[day] = {
                        day: day,
                        weight: e.weight,
                        weightRaw: e.weightRaw || String(e.weight),
                        reps: e.reps || '',
                        workout: e.day || h.workout || '',
                        imported: h.imported === true,
                        name: stripColors(e.name || '')
                    };
                }
            });
        });
        return Object.keys(byLift).map(function (key) {
            const points = Object.keys(byLift[key].days).sort().map(function (d) { return byLift[key].days[d]; });
            const first = points[0];
            const last = points[points.length - 1];
            let best = first;
            points.forEach(function (pt) { if (pt.weight > best.weight) best = pt; });
            return {
                lift: key,
                name: last.name || key,
                group: groupOf(last.name || key, last.workout),
                // 'new' one entry · 'slipping' below its best · 'up' above where it started · 'holding' otherwise
                status: points.length < 2 ? 'new' : last.weight < best.weight ? 'slipping' : last.weight > first.weight ? 'up' : 'holding',
                lastReps: last.reps,
                points: points.map(function (pt) {
                    return { day: pt.day, weight: pt.weight, weightRaw: pt.weightRaw, reps: pt.reps, imported: pt.imported, workout: pt.workout };
                }),
                first: first.weight,
                last: last.weight,
                lastDay: last.day,
                best: best.weight,
                bestDay: best.day,
                change: Math.round((last.weight - first.weight) * 100) / 100
            };
        }).sort(function (a, b) {
            return a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : a.name.localeCompare(b.name);
        });
    }

    // ---------- places: School and Home plans ----------
    // workoutData holds the active plan's four days, `place` (missing means
    // school) and `parked`: the other place's four days. History entries
    // carry `place` the same way; imported weeks have none, so they are school.
    const PLAN_DAYS = ['upperA', 'upperB', 'lowerA', 'lowerB'];

    function placeOf(obj) {
        return obj && obj.place === 'home' ? 'home' : 'school';
    }

    // one exercise in the app's shape; currentReps is the top of the range
    function planExercise(name, sets, reps, weight, rest, actualReps, targetMuscle, increaseWeightBy, machinePosition, startingSide, tips) {
        return {
            name: name, machinePosition: machinePosition, tips: tips, startingSide: startingSide,
            targetMuscle: targetMuscle, sets: sets, reps: reps, rest: rest,
            currentWeight: weight, currentReps: reps.split('-').pop(), actualReps: actualReps,
            increaseWeightBy: increaseWeightBy, goToFailure: 'No', cooldown: 'No',
            done: false, collapsed: false, altGroup: null, syncGroup: null
        };
    }

    // [name, sets, reps, weight, rest, actualReps, targetMuscle, increaseWeightBy, machinePosition, startingSide, tips]
    const WRIST_CURLS = ['Dumbbell Wrist Curls', '2', '12-15', '22.5', '1 min', '13-10-fail', 'Forearm flexors', '2.5 lbs', '', '', 'Warm up. Let DB roll toward fingers. Slow, controlled full range.'];
    const REVERSE_WRIST_CURLS = ['Reverse Dumbbell Wrist Curls', '2', '12-15', '17.5', '1 min', '12-11-fail', 'Forearm extensors', '2.5 lbs', '', '', 'Warm up. Full stretch down. Extend upward and hold.'];
    const HIP_THRUST = ['Smith Machine Hip Thrust', '3', '8-12', '200', '1-2 min', '8-7-6', 'Glutes, hamstrings', '', '', '', 'Ask for pad. Full hip extension. Hold and squeeze at top.'];
    const KNEE_RAISES = ['Weighted Hanging Knee Raises', '3', '12-15', '15', '1-2 min', '10-9-fail', 'Lower abs emphasis', '', '', '', 'Slow reps. No swinging. Secure weight properly.'];
    // same lift on both days: one row, linked so a logged weight shows on both
    const LATERAL_RAISES = ['Cable Lateral Raises', '3', '10-15', '17.5', '1 min', '8-7-6', 'Side delts', '2.5 lbs', 'Setting 5, knee height.', 'Left', 'Controlled reps. Every rep reaches the top, left especially. Controlled stretch across body.'];
    const RDL = ['Smith Machine Romanian Deadlifts', '3', '8-10', '145', '2-3 min', '7-7-6', 'Hamstrings, glutes, lower back', '5 lbs', '', '', 'Hinge, don\'t squat. Push hips far back. Feet directly underneath. Midfoot pressure. Big hamstring stretch. Aim for 10 reps.'];
    const LEG_CURLS = ['Seated Leg Curls', '3', '8-12', '110', '1-2 min', '8-7-6', 'Hamstrings', '', 'Settings left to right: 2, 4, 3/4.', '', 'Aim for 12 comfortable reps. Last-set partials.'];
    const LEG_EXTENSIONS = ['Leg Extensions', '3', '8-12', '170', '90s', '9-7-6', 'Quads', '', 'Setting 1.', '', 'Lean back fully.'];
    const CALF_RAISES = ['Leg Press Calf Raises', '3', '12-15', '300', '45s', '11-11-fail', 'Calves', '', 'Setting 8.', '', 'Forefeet between bottom two rings. Controlled reps. Half reps at end.'];
    const ROPE_CRUNCHES = ['Cable Rope Crunches', '3', '12-15', '75', '1 min', '11-10-fail', 'Upper abs', '2.5 lbs', 'Setting 15, bottom of chin.', '', 'Place 45 lb DB for setup. Curl torso, not arms. Breathe. Drop set by 10 lbs.'];
    const WOODCHOPPER = ['Cable Woodchopper', '2', '12-15', '45', '1 min', '11-11', 'Obliques', '', 'Setting 17, top of head.', 'Left', ''];
    const LINKED = [WRIST_CURLS, REVERSE_WRIST_CURLS, HIP_THRUST, KNEE_RAISES, LATERAL_RAISES, RDL, LEG_CURLS, LEG_EXTENSIONS, CALF_RAISES, ROPE_CRUNCHES, WOODCHOPPER];
    const HOME_ROWS = {
        upperA: [
            ['Wide Lat Pulldowns', '3', '8-12', '105', '2-3 min', '', 'Upper back', '5-10 lbs', 'Black bar.', '', 'Lean back enough to feel upper back squeeze.'],
            ['Machine Bench Press', '3', '6-8', '120', '2-3 min', '5-5-4', 'Chest, triceps, front delts', '', '', '', 'Warm up thoroughly.'],
            ['Lat Pulldowns', '3', '8-10', '100', '1-2 min', '7-6-6', 'Lats, biceps, traps', '5-10 lbs', 'Leg lock 2.', '', 'Thumb over. Pull to middle chest. Drive elbows down. Slow negative. Use straps.'],
            ['Incline Dumbbell Press', '3', '6-8', '55', '1-2 min', '', 'Upper chest, triceps, front delts', '', 'Bench 3.', '', 'Warm up. Stretch the muscle and go deep.'],
            ['Dumbbell Shoulder Press', '3', '6-10', '45', '75s', '5-4-4', 'Front delts, side delts, triceps', '5 lbs', '', '', 'Warm up once. DBs at approximately 45 degrees. Controlled reps. No leaning back. No failure.'],
            ['Incline Dumbbell Curls', '3', '8-12', '27.5', '1 min', '9-7-6', 'Biceps, long head', '2.5 lbs', 'Setting 5, 45 degrees.', '', 'Warm up. Full stretch. No swinging.'],
            ['Rear Delt Fly Machine', '3', '10-12', '85', '45s', '10-10-8', 'Rear delts, traps', '', '', '', 'Arms nearly straight. Extend to sides, hold and return slowly.'],
            LATERAL_RAISES,
            ['Triceps Pushdowns', '3', '10-12', '45', '1 min', '', 'Triceps', '5 lbs', 'Rope. Top cable setting.', '', 'Elbows back and pinned. Full extension.'],
            WRIST_CURLS,
            REVERSE_WRIST_CURLS
        ],
        upperB: [
            ['Wide Seated Cable Row', '3', '8-10', '100', '2-3 min', '9-8-7', 'Upper back', '5 lbs', '', '', 'No rocking. Pull all the way to upper chest. Use straps.'],
            ['Incline Dumbbell Bench Press', '3', '6-8', '55', '1-2 min', '7-6-5', 'Upper chest, triceps, front delts', '', 'Bench 3.', '', 'Warm up. Go deep. More weight/rep focus than Upper A.'],
            ['Narrow Seated Cable Row', '3', '8-10', '130', '1-2 min', '7-7-6', 'Mid-back, lats, traps', '5 lbs', '', '', 'No rocking. Use straps. Full contraction and stretch.'],
            ['Machine Chest Flyes', '3', '10-15', '100', '1 min', '11-9-7', 'Chest isolation', '', '', '', 'Keep back pinned to chair. Last-set partials until failure.'],
            LATERAL_RAISES,
            ['Preacher Dumbbell Curls', '3', '8-12', '27.5', '45s', '7-6-4', 'Biceps, short head', '', 'Setting 5.', '', 'Warm up. Don\'t force last set.'],
            ['Cable Overhead Extension', '3', '12-15', '25', '90s', '11-9-8', 'Triceps, long head', '2.5 lbs', 'Setting 8, top of 小鸡鸡. Rope.', '', 'Slight forward lean. Fixed elbows.'],
            ['Dumbbell Hammer Curls', '3', '8-12', '25', '90s', '7-6-5', 'Brachioradialis, biceps', '', '', '', 'Warm up. No swinging. Very slow reps.'],
            ['Dumbbell External Rotations', '3', '12-15', '20', '45s', '7-6-6', 'Rotator cuff', '', '', '', 'Very slow and controlled. Keep elbows up and flat.'],
            WRIST_CURLS,
            REVERSE_WRIST_CURLS
        ],
        lowerA: [
            HIP_THRUST,
            RDL,
            ['Angled Leg Press', '3', '10-12', '250 or 220', '1-2 min', '', 'Quads, glutes', '', 'Setting 3. Inclined chair.', '', 'Feet positioned for quad emphasis. Go deep without rounding lower back. Pull yourself firmly into chair.'],
            LEG_CURLS,
            LEG_EXTENSIONS,
            CALF_RAISES,
            ROPE_CRUNCHES,
            WOODCHOPPER,
            KNEE_RAISES
        ],
        lowerB: [
            HIP_THRUST,
            ['Smith Machine Squats', '3', '6-8', '110', '90s', '6-6-5', 'Quads, glutes', '', '', '', 'Warm up twice. Hip-width stance, not too wide. Go deep with control. Set safety stops before approaching failure.'],
            RDL,
            LEG_EXTENSIONS,
            LEG_CURLS,
            CALF_RAISES,
            ROPE_CRUNCHES,
            WOODCHOPPER,
            KNEE_RAISES
        ]
    };
    const HOME_PLAN = {};
    PLAN_DAYS.forEach(function (d) {
        HOME_PLAN[d] = HOME_ROWS[d].map(function (r) {
            const e = planExercise.apply(null, r);
            // a link copies every field to the other day, so only rows shared
            // by both days are linked
            const shared = LINKED.indexOf(r);
            if (shared !== -1) e.syncGroup = 'sync-home-' + shared;
            return e;
        });
    });

    // Swaps the active plan with the parked one and sets `place`. Returns a
    // new object (a deep copy, so later in-place edits never reach the old
    // one); switching to the active place returns data as is. First switch
    // to home with nothing parked loads a copy of HOME_PLAN.
    function switchPlace(data, place) {
        if (place !== 'school' && place !== 'home') return data;
        if (placeOf(data) === place) return data;
        const next = JSON.parse(JSON.stringify(data && typeof data === 'object' ? data : {}));
        const parked = next.parked && typeof next.parked === 'object' &&
            PLAN_DAYS.some(function (d) { return Array.isArray(next.parked[d]); }) ? next.parked : null;
        const incoming = parked || (place === 'home' ? JSON.parse(JSON.stringify(HOME_PLAN)) : {});
        const outgoing = {};
        PLAN_DAYS.forEach(function (d) {
            outgoing[d] = Array.isArray(next[d]) ? next[d] : [];
            next[d] = Array.isArray(incoming[d]) ? incoming[d] : [];
        });
        next.parked = outgoing;
        next.place = place;
        return next;
    }

    const Lifts = {
        HOME_PLAN: HOME_PLAN,
        placeOf: placeOf,
        switchPlace: switchPlace,
        progress: progress,
        groupOf: groupOf,
        parseWeight: parseWeight,
        fixPerSideWeights: fixPerSideWeights,
        liftKey: liftKey,
        repsDone: repsDone,
        snapshotExercise: snapshotExercise,
        snapshotDay: snapshotDay,
        exportDate: exportDate,
        readExport: readExport,
        importEntry: importEntry,
        mergeImports: mergeImports,
        realWorkouts: realWorkouts,
        isBlank: isBlank
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = Lifts;
    else root.Lifts = Lifts;
})(this);

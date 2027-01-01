# Workout

A small workout log for a phone. Static files, no build step, no dependencies. Works offline once it has been opened.

The programs here are public. Logged weights are not in this repo: they stay in `localStorage` on the phone, and the Program page backs them up to a file and restores them.

## Saving the log to a private repo

On the Program page, connect a private repo with a fine-grained token limited to that repo, Contents set to read and write. The app then keeps `log.json` there: at the end of a workout, every ten minutes while there are changes, and when it is opened or back online. If two devices write, their logs are merged.

The token stays in this browser's storage and is never in a backup or in `log.json`. Every site under the same `github.io` address shares that storage, so only keep code you trust there.

**End workout** closes a workout with sets left undone: it stops the timers, keeps what was logged and saves to the repo at once. **Resume workout** takes it back.

## Reading the log

`sessions` holds one entry per workout, keyed `<monday>_<program>_<day>`.

- `goals` is how many sets were planned for each exercise, and `entries` is what was logged. A set missing from `entries` was not done.
- `startedAt` is the first logged set, or the Start workout clock button. `endedAt` is there only when End workout was pressed; a workout with every planned set logged is complete without it. `reopenedAt` means it was resumed after that.
- A set's `at` is when it was ticked off, which can be long after it was lifted. It decides which copy wins in a merge. It does not measure rest, set length or pace.

The plus and minus under each exercise change the number of sets for that one workout. The next week starts from the plan again.

## Change or add a program

Programs are JSON in `programs/`. To add one, drop in `programs/<id>.json` and add `<id>` to `programs/index.json`. The first in that list is the default. The app shows a pushed change the second time it is opened.

```json
{
  "schema": 1,
  "id": "my-program",
  "name": "My program",
  "targetMin": 60,
  "days": [{
    "id": "legs", "name": "Legs, squat", "short": "Legs", "weekday": 1, "timeMin": "about 50",
    "exercises": [{
      "id": "barbell-back-squat", "name": "Barbell Back Squat", "muscle": "Quads",
      "sets": 3, "reps": "4–6", "warmup": "2–3", "restMin": "3",
      "subs": ["Leg Press", "Barbell Front Squat"]
    }]
  }]
}
```

- `weekday` is 0 for Sunday to 6 for Saturday.
- Neighbours with the same `pair` letter are done back to back.
- `"optional": true` puts an exercise under Optional: it can be logged, but the day and the weekly plan are complete without it.
- `"week": "2026-12-28"` shows an exercise in the week of that Monday only.
- Other fields you can add: `note`, `rpeEarly`, `rpeLast`, `technique` (for the last set), `perSide`, and `"kind": "time"` with `minutes` for cardio.
- Keep a day's `id` and an exercise's `id` once something is logged under them. History follows the exercise's `name`, so spell it the same way across programs. Last time's numbers fill in only where the rep ranges are close, so a set of 12 never prefills a set of 5.

## Core add-ons

`addons/core.json` holds short core workouts. The app offers them at the bottom of each day, and adding one is for that day only. They use the same exercise fields, plus `"unit": "sec"` for holds and carries, and `"bodyweight": true` where a blank weight means bodyweight. Exercise ids there start with `core-`, so they never meet a program's own.

## Demos

`demos/demos.json` maps an exercise's name to a picture in `demos/` and a video page. The pictures hold two positions side by side, or one for a hold (`"still": true`). A name that is not in the file gets a YouTube search instead. The videos are links to MuscleWiki and YouTube; none are copied here.

Exercise data by [RepDB](https://repdb.co). Its pictures are free to use inside an app with that credit, and may not be passed on as a dataset: see [its license](https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md).

## Tests

`npm i --no-save jsdom && node test/app.test.js && node test/sw.test.js`

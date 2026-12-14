# Weekly Arabic names (for the weekly Claude routine)

The user does not want Wikipedia/Wikidata or any paid AI for names. New names are translated by hand once a week, the same way as the 9144 names in names3.json (Dec 2026).

## Where the list is
- The FT server (worker ft-ai, file worker/names.js in uiopjh1/ft-app) collects every player/club name the app could not find in Arabic, at GET https://ft-ai.a13281701.workers.dev/names/missing (KV key nm:miss:v1, max 6000, names drop after 60 days).
- This repo copies it every day at 02:40 UTC (workflow names-missing.yml, script names-missing.mjs) into **names_missing.json**, minus names already in names.json / names2.json / names3.json / spl_players.json.
  - players: [{ n: "English name", first: "YYYY-MM-DD", lower?: true }] (lower = only the simplified lower-case form is known; write the key as given)
  - clubs: same shape.
- The worker host is blocked from Claude's sandbox; read the list from this repo, not from the worker. To refresh first: `gh api -X POST repos/uiopjh1/ft-data/actions/workflows/names-missing.yml/dispatches -f ref=main`, wait ~1 min, `git pull`.

## Players and coaches -> names3.json
1. `git pull` this repo. Read names_missing.json players.
2. Write each name in the common Arabic football spelling (how Arabic sports media write it; Arabic names in their real Arabic spelling). Arabic letters and spaces only, no diacritics, use ي not ی and ك not ک. Skip anything that is not a person's name.
3. Add them to names3.json under "players" as `"English name": {"ar": "..."}` (keep the file's other entries; JSON stays one line is fine). Do not overwrite existing keys.
4. Check: every value matches /^[ء-ي ]+$/, the file parses, the count added equals the count translated.
5. Commit and push to main ("names3: weekly Arabic names (N)"). The app reads names3.json at every start, so no app publish is needed. Then dispatch names-missing.yml so the list shrinks.

## Clubs -> app code
Club names are in the app's teamNames.js (repo uiopjh1/ft-app, RAW list, block "أسماء مضافة"). Add keys the same way as the 14 Dec block (`['=normalizedname','الاسم']`), check with `node --input-type=module --check < teamNames.js`, then commit with "[ota]" in the message (publishes to phones; this also redeploys the worker). Never push a non-[ota] ft-app commit right after an [ota] one until its EAS Update run has finished.

## Saudi league players
spl_players.json (workflow spl-players.yml, daily from spl.com.sa) has the official Arabic name of every Roshn league player. They are already used on the player card, match line-ups and fantasy.

## Never
- No Wikipedia/Wikidata, no paid translation.
- Do not touch fantasy saving/points code.

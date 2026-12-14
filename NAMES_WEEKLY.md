# Arabic names (for the daily Claude routine, 2:17 PM Riyadh)

The user does not want Wikipedia/Wikidata or any paid AI for names. New names are translated once a day (the routine was made daily on 15 Dec), the same way as the 9144 names in names3.json (Dec 2026).

## Where the list is
- The FT server (worker ft-ai, file worker/names.js in uiopjh1/ft-app) collects every player/club name the app could not find in Arabic, at GET https://ft-ai.a13281701.workers.dev/names/missing (KV key nm:miss:v1, max 6000, names drop after 60 days).
- This repo copies it every day at 02:40 UTC (workflow names-missing.yml, script names-missing.mjs) into **names_missing.json**, minus names already in names.json / names2.json / names3.json / spl_players.json.
  - players: [{ n: "English name", first: "YYYY-MM-DD", lower?: true }] (lower = only the simplified lower-case form is known; write the key as given)
  - clubs: same shape.
- The worker host is blocked from Claude's sandbox; read the list from this repo, not from the worker. To refresh first: `gh api -X POST repos/uiopjh1/ft-data/actions/workflows/names-missing.yml/dispatches -f ref=main`, wait ~1 min, `git pull`.

## Check the official sources first
Before writing any player name yourself, look it up in these files (all in this repo):
1. **spl_players.json** (Saudi Roshn league, official spl.com.sa, daily): fields en / ar / club. If the missing name matches one player (same name after removing accents, hyphens, "Al"/"El"; or every word of the missing name is in theirs) and only one player matches, use its ar.
2. **uae_players.json** (UAE ADNOC Pro League, official uaeproleague.ae, weekly on Mondays, workflow uae-players.yml): fields id (the league's slug, made from the full legal name), en (short name), ar, nat (2-letter country), club. Match the same way (the id slug also counts as the full name). Use its ar only when:
   - nat is an Arab country (AE SA QA KW BH OM YE IQ SY JO LB PS EG SD LY TN DZ MA MR), and the English name is an Arabic name (not a naturalised Brazilian/European like Caio, Willyan, Kevin Agudelo), and
   - the Arabic writes the same name parts as the English (the league often writes a different family or tribe name, like "Ahmed Shambih" = "أحمد البلوشي", or adds the middle name; then keep the parts of the English name and only borrow the league's spelling of those parts).
   For foreign players the league's Arabic is often a weak transliteration (Petrović -> بتروفيك); write the usual media spelling yourself (بتروفيتش).
3. If neither file has the player, write the name yourself as below.
Checked on 14 Dec 2026 and NOT usable (do not use): FotMob and Kooora (their terms forbid copying/scraping), Wikipedia/Wikidata (user said no: wrong and out of date), Sofascore (blocks servers), Qatar Stars League and Egyptian Pro League sites (no player pages), jfa.jo and bfa.bh (their robots.txt block AI bots), other news sites (beIN, Yallakora, FilGoal, Btolat: not used).

## Players and coaches -> names3.json
1. `git pull` this repo. Read names_missing.json players.
2. For each name, first check the official sources above. Otherwise write each name in the common Arabic football spelling (how Arabic sports media write it; Arabic names in their real Arabic spelling). Arabic letters and spaces only, no diacritics, use ي not ی and ك not ک. Skip anything that is not a person's name.
3. Add them to names3.json under "players" as `"English name": {"ar": "..."}` (keep the file's other entries; JSON stays one line is fine). Do not overwrite existing keys.
4. Check: every value matches /^[ء-ي ]+$/, the file parses, the count added equals the count translated.
5. Commit and push to main ("names3: weekly Arabic names (N)"). The app reads names3.json at every start, so no app publish is needed. Then dispatch names-missing.yml so the list shrinks.

## Clubs -> app code
Club names are in the app's teamNames.js (repo uiopjh1/ft-app, RAW list, block "أسماء مضافة"). Add keys the same way as the 14 Dec block (`['=normalizedname','الاسم']`), check with `node --input-type=module --check < teamNames.js`, then commit with "[ota]" in the message (publishes to phones; this also redeploys the worker). Never push a non-[ota] ft-app commit right after an [ota] one until its EAS Update run has finished.

## Saudi league players
spl_players.json (workflow spl-players.yml, daily from spl.com.sa) has the official Arabic name of every Roshn league player. They are already used on the player card, match line-ups and fantasy.

## Never
- Until 19 Dec 2026: do not change existing names of Saudi league players (fantasy uses them while round 16 runs). Adding missing ones is fine.
- No Wikipedia/Wikidata, no paid translation.
- Do not touch fantasy saving/points code.

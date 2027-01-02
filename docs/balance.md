# Balance

The bonus counts for the whole table, so nobody can win by a lucky bonus. The faces should still be
worth about the same, so that no round decides the game. The red die is allowed to be wilder,
and the blue die is about luck.

## Equal strength

`tools/balance.c` solves the whole 13-round game exactly and measures how many points each bonus adds
to a turn. It does so for perfect play, and for a simple strategy that only looks at the current turn.

```sh
gcc -O3 -march=native -fopenmp tools/balance.c -o /tmp/balance -lm
/tmp/balance yellow                     # values of the game
/tmp/balance red
/tmp/balance blue
/tmp/balance red 40000 hunt=30 upper=12 # number of games, other values to try
```

Check of the solver: without any bonus it gives 245.9 points, the known optimum for the classic game
without extra points for a second five of a kind.

Results for the current values (points per turn).

**Yellow die** (perfect play reaches 332.5 points per game):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Sechster Würfel | 5.41 | 5.46 | 5.37 | 5.68 |
| Langer Atem | 6.06 | 5.91 | 6.19 | 6.23 |
| Schubser | 8.04 | 7.69 | 8.34 | 4.52 |
| Taschengeld | 6.50 | 6.99 | 6.08 | 6.33 |
| Turbo | 5.62 | 6.48 | 4.89 | 5.34 |
| Bunte Tüte | 5.86 | 6.19 | 5.57 | 5.31 |

**Red die** (perfect play reaches 345.5 points per game):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Joker | 10.68 | 9.74 | 11.49 | 5.13 |
| Knüffel-Jagd | 6.04 | 7.63 | 4.67 | 4.14 |
| Oben stark | 6.68 | 8.12 | 5.43 | 3.33 |
| Unten stark | 6.54 | 7.67 | 5.56 | 4.35 |
| Langer Atem | 5.74 | 5.40 | 6.03 | 6.23 |
| Schubser | 7.71 | 6.92 | 8.39 | 4.52 |

**Blue die** (perfect play reaches 315.6 points per game; the points count while the dice show the combination, in any field):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Dreierpasch (+10) | 6.04 | 6.84 | 5.36 | 4.98 |
| Viererpasch (+27) | 6.26 | 7.13 | 5.52 | 5.10 |
| Full House (+25) | 5.59 | 6.39 | 4.91 | 4.52 |
| Kleine Straße (+18) | 5.77 | 6.41 | 5.23 | 4.61 |
| Große Straße (+35) | 4.64 | 4.95 | 4.37 | 3.57 |
| Knüffel (+100) | 3.61 | 4.13 | 3.15 | 3.25 |

The Joker is the strongest face on purpose. The three point bonuses are worth more early, while the
matching fields are still free.

The Schubser rewards skill most: strong for experts, weaker for beginners, about 6.3 in the middle. Since 0.25.0 it goes round, a 6 can
become a 1 and a 1 a 6; that made it worth 0.4 to 0.5 points more per turn.

**Mixed D18:** the same 18 faces with the same values. Langer Atem and Schubser are on it twice, because the yellow and the
red die both have them. The solver does not know this die, the simulation below does.

When you change a number in `shared/rules.js`, run the solver again and update the tables here and in the README.

## Order

`drawBonuses` gives the bonus die a memory. Each time a face has come up, its chance is halved, and the bonus of the round
before cannot come again at once. Everything else is open, so the next face is never certain. All rounds are drawn on the
server when the game starts, and nobody is told before the die is thrown. In 200,000 drawn games with six faces:

| | Memory | Pure chance |
| --- | --- | --- |
| The same bonus twice in a row | never | 89% |
| A face that never comes up in a game | 2% | 49% |
| A face that comes up four times or more | 15% | 78% |

The mixed D18 follows the same rule with its 18 faces. Until 0.18.2 each face came up exactly once in rounds 1–6 and once more in
rounds 7–12 (on the D18 at most once), which made the last ones predictable. Simulated again with the memory (3000 games
per cell), the points move by at most 3 on average and the better bot wins as often as before (at most 2 percentage points
difference), so the values of the bonuses stay as they are.

Bonus points never count towards the 63 points for the upper bonus, and a crossed-out field gets none.

## Simulated games

`tools/simulate.js` lets three kinds of bots play complete games with the real game code: a **pro** who works
out every turn, a **casual** player who guesses roughly, and a **novice** who keeps equal dice or a started
straight. `node tools/simulate.js 1000` plays about 200,000 games in one to two minutes. The figures below are from
a run with 5250, a little over one million games. Since 0.15.1 Taschengeld brings +7 (before: +6) and Viererpasch +27 (before: +22);
the yellow, blue and mixed dice and these two bonuses were simulated again with 4000 games per cell.

Average points per player, three equal bots at a table:

| | Classic | Yellow die | Red die | Blue die | Mixed D18 |
| --- | --- | --- | --- | --- | --- |
| Pro | 231 | 322 | 340 | 304 | 323 |
| Casual | 217 | 305 | 323 | 294 | 309 |
| Novice | 207 | 274 | 286 | 253 | 273 |

How often the better bot wins a game for two (± 1 to 2):

| | Classic | Yellow die | Red die | Blue die | Mixed D18 |
| --- | --- | --- | --- | --- | --- |
| Pro against novice | 67% | 80% | 80% | 70% | 75% |
| Pro against casual | 59% | 62% | 62% | 54% | 58% |
| Casual against novice | 57% | 71% | 74% | 66% | 70% |

Points one bonus is worth in a turn (± 0.2, Knüffel ± 0.3):

| Bonus | Pro | Casual | Novice |
| --- | --- | --- | --- |
| Sechster Würfel | 7.1 | 6.9 | 6.1 |
| Langer Atem | 7.5 | 6.2 | 5.2 |
| Schubser | 9.6 | 9.3 | 5.5 |
| Taschengeld | 6.1 | 6.1 | 5.7 |
| Turbo | 5.6 | 5.8 | 4.5 |
| Bunte Tüte | 5.5 | 5.5 | 4.9 |
| Joker | 13.7 | 13.5 | 11.1 |
| Knüffel-Jagd | 6.1 | 6.6 | 4.0 |
| Oben stark | 6.0 | 5.7 | 5.7 |
| Unten stark | 5.5 | 5.7 | 4.5 |
| Dreierpasch | 5.5 | 5.8 | 5.4 |
| Viererpasch | 5.9 | 6.1 | 5.5 |
| Full House | 5.6 | 6.0 | 2.7 |
| Kleine Straße | 5.5 | 6.3 | 2.6 |
| Große Straße | 4.5 | 5.3 | 2.1 |
| Knüffel | 3.6 | 3.7 | 3.8 |

The table is from before the Schubser went round (0.25.0). Games simulated after that (1500 per cell) have the same averages
within 4 points, and the better bot wins as often as before (at most 2 percentage points difference).

- With the yellow and the red die games stay as close as in Classic: the winner leads by 33 to 37 points, and the
  leader after round 10 still loses about every third game.
- The blue die is the lucky one: a big combination decides games. The winner leads by 60 to 65 points, and a pro beats
  a casual player in only 54% of the games. That is on purpose: it is the thrill of this die.
- The mixed D18 lies between the others, in points and in luck: the winner leads by 45 to 49 points, and the
  leader after round 10 wins 71 to 72% of the games (yellow and red about 67%, blue about 77%).
- Every face of the D18 has the same chance: 1 in 18 in the first round, and 61% to come up at some time in a
  game. Langer Atem and Schubser, which are on it twice, come up at least once in 86% of the games.
- The yellow and the red bonuses reward skill: the better bot wins more often with a bonus die than without.
- Stronger values for the rare combinations were tried and left out: with Große Straße +42, Knüffel +150 and Viererpasch +27
  the winner on the blue die leads by 76 instead of 63 points (casual).
- The seat does not matter: each of the three wins 32 to 35% of the games.
- Bonuses that change dice are worth more here than in the solver, because they also repair the small
  mistakes of players who are not perfect. The Joker is worth about twice as much as any point bonus.

## Real games

The solver does not know how people really play. So the server writes one line per turn to
`stats.jsonl` in its data folder: mode, die, round, number of players, bonus, field, points, bonus points,
number of rolls, and whether the Schubser or Joker was used. No names, addresses, table codes or times.
Turns played automatically do not count, and neither do tables opened with `/?test`.

```sh
npm run stats                       # local
docker compose exec knueffel node server/stats-report.js
```

The report compares every turn with the average for its field. Classic games show the value without
a bonus. Look at the ± range before changing anything: a few dozen games are needed.

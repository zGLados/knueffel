# Balance

The bonus counts for the whole table, so nobody can win by a lucky bonus. The faces should still be
worth about the same, so that no round decides the game. The red die is allowed to be wilder.

## Equal strength

`tools/balance.c` solves the whole 13-round game exactly and measures how many points each bonus adds
to a turn. It does so for perfect play, and for a simple strategy that only looks at the current turn.

```sh
gcc -O3 -march=native -fopenmp tools/balance.c -o /tmp/balance -lm
/tmp/balance yellow                     # values of the game
/tmp/balance red
/tmp/balance red 40000 hunt=30 upper=12 # number of games, other values to try
```

Check of the solver: without any bonus it gives 245.9 points, the known optimum for the classic game
without extra points for a second five of a kind.

Results for the current values (points per turn).

**Yellow die** (perfect play reaches 329.3 points per game):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Sechster Würfel | 5.43 | 5.48 | 5.39 | 5.68 |
| Langer Atem | 6.09 | 5.95 | 6.22 | 6.23 |
| Schubser | 7.54 | 7.21 | 7.82 | 4.11 |
| Taschengeld | 5.56 | 5.99 | 5.19 | 5.43 |
| Turbo | 5.63 | 6.48 | 4.90 | 5.34 |
| Bunte Tüte | 5.84 | 6.18 | 5.56 | 5.31 |

**Red die** (perfect play reaches 344.4 points per game):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Joker | 10.73 | 9.82 | 11.50 | 5.13 |
| Knüffel-Jagd | 6.04 | 7.62 | 4.69 | 4.14 |
| Oben stark | 6.66 | 8.10 | 5.42 | 3.33 |
| Unten stark | 6.57 | 7.73 | 5.58 | 4.35 |
| Langer Atem | 5.77 | 5.45 | 6.05 | 6.23 |
| Schubser | 7.26 | 6.49 | 7.92 | 4.11 |

The Joker is the strongest face on purpose. The three point bonuses are worth more early, while the
matching fields are still free.

The Schubser rewards skill most: strong for experts, weaker for beginners, about 5.8 in the middle.

When you change a number in `shared/rules.js`, run the solver again and update the tables here and in the README.

## Order

`drawBonuses` shuffles the six faces of the chosen die like a small deck: each comes up once in rounds 1–6 and once more in
rounds 7–12, round 13 is open. The result is fixed on the server when the game starts, and nobody is told
before the die is thrown.

Bonus points never count towards the 63 points for the upper bonus, and a crossed-out field gets none.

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

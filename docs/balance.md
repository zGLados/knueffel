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

## Simulated games

`tools/simulate.js` lets three kinds of bots play complete games with the real game code: a **pro** who works
out every turn, a **casual** player who guesses roughly, and a **novice** who keeps equal dice or a started
straight. `node tools/simulate.js 1250` plays about 180,000 games in a good minute.

Average points per player, three equal bots at a table:

| | Classic | Yellow die | Red die |
| --- | --- | --- | --- |
| Pro | 231 | 320 | 341 |
| Casual | 216 | 303 | 323 |
| Novice | 207 | 274 | 285 |

How often the better bot wins a game for two (± 3):

| | Classic | Yellow die | Red die |
| --- | --- | --- | --- |
| Pro against novice | 66% | 78% | 81% |
| Pro against casual | 60% | 65% | 62% |
| Casual against novice | 56% | 68% | 73% |

Points one bonus is worth in a turn (± 0.4):

| Bonus | Pro | Casual | Novice |
| --- | --- | --- | --- |
| Sechster Würfel | 7.1 | 6.9 | 6.0 |
| Langer Atem | 7.5 | 6.5 | 5.2 |
| Schubser | 9.7 | 9.5 | 5.3 |
| Taschengeld | 5.1 | 5.0 | 4.9 |
| Turbo | 5.7 | 5.9 | 4.4 |
| Bunte Tüte | 5.8 | 5.7 | 4.8 |
| Joker | 13.8 | 13.5 | 11.1 |
| Knüffel-Jagd | 6.5 | 6.4 | 3.7 |
| Oben stark | 6.0 | 5.6 | 5.6 |
| Unten stark | 5.7 | 5.8 | 4.7 |

- Games stay as close as in Classic: the winner leads by 31 to 37 points in every mode, and the leader after
  round 10 still loses about every third game.
- The bonuses reward skill, not luck: the better bot wins more often with a bonus die than without.
- The seat does not matter: each of the three wins 30 to 36% of the games.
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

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

**Blue die** (perfect play reaches 312.9 points per game; the points count while the dice show the combination, in any field):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Dreierpasch (+10) | 6.05 | 6.85 | 5.37 | 4.98 |
| Viererpasch (+22) | 5.02 | 5.75 | 4.39 | 4.14 |
| Full House (+25) | 5.60 | 6.40 | 4.91 | 4.52 |
| Kleine Straße (+18) | 5.76 | 6.38 | 5.23 | 4.61 |
| Große Straße (+35) | 4.62 | 4.93 | 4.36 | 3.57 |
| Knüffel (+100) | 3.61 | 4.14 | 3.16 | 3.25 |

The Joker is the strongest face on purpose. The three point bonuses are worth more early, while the
matching fields are still free.

The Schubser rewards skill most: strong for experts, weaker for beginners, about 5.8 in the middle.

**Mixed D18:** the same 18 faces with the same values. Langer Atem and Schubser are on it twice, because the yellow and the
red die both have them. The solver does not know this die, the simulation below does.

When you change a number in `shared/rules.js`, run the solver again and update the tables here and in the README.

## Order

`drawBonuses` shuffles the six faces of the chosen die like a small deck: each comes up once in rounds 1–6 and once more in
rounds 7–12, round 13 is open. The result is fixed on the server when the game starts, and nobody is told
before the die is thrown. The mixed D18 is one deck of 18 for the whole game, so no face comes up twice and five stay out.

Bonus points never count towards the 63 points for the upper bonus, and a crossed-out field gets none.

## Simulated games

`tools/simulate.js` lets three kinds of bots play complete games with the real game code: a **pro** who works
out every turn, a **casual** player who guesses roughly, and a **novice** who keeps equal dice or a started
straight. `node tools/simulate.js 1000` plays about 200,000 games in one to two minutes. The figures below are from
a run with 5250, a little over one million games; those of the mixed D18 are from a later run with 8000 (`node tools/simulate.js 8000 mix`, 48,000 games).

Average points per player, three equal bots at a table:

| | Classic | Yellow die | Red die | Blue die | Mixed D18 |
| --- | --- | --- | --- | --- | --- |
| Pro | 231 | 319 | 340 | 300 | 321 |
| Casual | 217 | 303 | 324 | 292 | 307 |
| Novice | 207 | 274 | 285 | 252 | 271 |

How often the better bot wins a game for two (± 1, with another 8000 games for each cell):

| | Classic | Yellow die | Red die | Blue die | Mixed D18 |
| --- | --- | --- | --- | --- | --- |
| Pro against novice | 67% | 78% | 81% | 70% | 76% |
| Pro against casual | 59% | 62% | 61% | 54% | 57% |
| Casual against novice | 58% | 70% | 74% | 67% | 70% |

Points one bonus is worth in a turn (± 0.2, Knüffel ± 0.3):

| Bonus | Pro | Casual | Novice |
| --- | --- | --- | --- |
| Sechster Würfel | 7.1 | 6.9 | 6.1 |
| Langer Atem | 7.5 | 6.2 | 5.2 |
| Schubser | 9.6 | 9.3 | 5.5 |
| Taschengeld | 5.3 | 5.3 | 4.9 |
| Turbo | 5.6 | 5.8 | 4.5 |
| Bunte Tüte | 5.5 | 5.5 | 4.9 |
| Joker | 13.7 | 13.5 | 11.1 |
| Knüffel-Jagd | 6.1 | 6.6 | 4.0 |
| Oben stark | 6.0 | 5.7 | 5.7 |
| Unten stark | 5.5 | 5.7 | 4.5 |
| Dreierpasch | 5.5 | 5.8 | 5.4 |
| Viererpasch | 4.4 | 4.8 | 4.6 |
| Full House | 5.6 | 6.0 | 2.7 |
| Kleine Straße | 5.5 | 6.3 | 2.6 |
| Große Straße | 4.5 | 5.3 | 2.1 |
| Knüffel | 3.6 | 3.7 | 3.8 |

- With the yellow and the red die games stay as close as in Classic: the winner leads by 33 to 37 points, and the
  leader after round 10 still loses about every third game.
- The blue die is the lucky one: a big combination decides games. The winner leads by 60 to 64 points, and a pro beats
  a casual player in only 54% of the games. That is on purpose: it is the thrill of this die.
- The mixed D18 lies between the others, in points and in luck: the winner leads by 43 to 47 points, and the
  leader after round 10 wins 71 to 73% of the games (yellow and red about 67%, blue about 77%).
- Every face of the D18 has the same chance: 1 in 18 in the first round, and 13 of 18 (72%) to come up at some time in a
  game. Langer Atem and Schubser, which are on it twice, come up at least once in 93% of the games.
- The yellow and the red bonuses reward skill: the better bot wins more often with a bonus die than without.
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

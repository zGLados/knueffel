# Balance

Two things could make the bonus die unfair: bonuses of different strength, and luck in who gets which.

## Equal strength

`tools/balance.c` solves the whole 13-round game exactly and measures how many points each bonus adds
to a turn. It does so for perfect play, and for a simple strategy that only looks at the current turn.

```sh
gcc -O3 -march=native -fopenmp tools/balance.c -o /tmp/balance -lm
/tmp/balance                # values of the game
/tmp/balance 8 40 2 1       # flat points, percent, points per number, extra rolls
```

Check of the solver: without any bonus it gives 245.9 points, the known optimum for the classic game
without extra points for a second five of a kind.

Results for the current values (points per turn):

| Bonus | Perfect play | Rounds 1–6 | Rounds 7–13 | Simple play |
| --- | --- | --- | --- | --- |
| Sechster Würfel | 5.43 | 5.48 | 5.39 | 5.68 |
| Langer Atem | 6.09 | 5.95 | 6.22 | 6.23 |
| Schubser | 7.54 | 7.21 | 7.82 | 4.11 |
| Taschengeld | 5.56 | 5.99 | 5.19 | 5.43 |
| Turbo | 5.63 | 6.48 | 4.90 | 5.34 |
| Bunte Tüte | 5.84 | 6.18 | 5.56 | 5.31 |

The Schubser rewards skill most: strong for experts, weaker for beginners, about 5.8 in the middle.

When you change a number in `shared/rules.js`, run the solver again and update the tables here and in the README.

## Equal luck

The bonuses are not drawn independently. `drawBonuses` shuffles a Latin square: in one round all
players have different bonuses, and in rounds 1–6 and again in rounds 7–12 everybody gets every bonus
exactly once. Only round 13 is open.

Bonus points never count towards the 63 points for the upper bonus, and a crossed-out field gets none.

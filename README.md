# Knüffel

A multiplayer dice game for the browser: five dice, a score sheet, and a yellow bonus die that brings
a new bonus for the whole table each round. Made for [knüffel.app](https://knüffel.app). The game itself is in German.

![A game with three players: score sheet on the left, dice and the current bonus on the right](docs/images/game.png)

- 1 to 6 players per table, join by link or five-letter code, no account
- Classic mode without the bonus die, chosen at the table
- Phone and desktop, spectators, quick reactions, rematch
- Real 3D dice: hold the button to shake, let go to throw; flick the bonus die with a finger; sound and vibration
- The server rolls the dice and checks every move
- A reload or a server restart does not end a running game; turns of players who are away are played automatically

## The bonus die

At the start of each round one player, in turn, throws it. Its bonus then counts for everybody in this round.

![Six dice being shaken and thrown, one of them yellow because of the bonus](docs/images/throw.png)

| Face | Effect | Perfect play | Simple play |
| --- | --- | --- | --- |
| Sechster Würfel | roll six dice, the best five count | 5.4 | 5.7 |
| Langer Atem | five rolls instead of three | 6.1 | 6.2 |
| Schubser | turn one die up or down by one, once | 7.5 | 4.1 |
| Taschengeld | +6 points | 5.6 | 5.4 |
| Turbo | +30 % | 5.6 | 5.3 |
| Bunte Tüte | +2 points per different number | 5.8 | 5.3 |

The last columns show how many points the bonus is worth per turn. How that is measured: [docs/balance.md](docs/balance.md).

<img src="docs/images/phone.png" width="300" alt="Six players on a phone: the field Sechser is selected for 12 points">

## Run it

Needs Node.js 22 or newer.

```sh
npm install
npm start        # http://localhost:3000
npm test
```

With Docker: `docker compose up -d --build`. Behind Traefik: see [docs/deployment.md](docs/deployment.md).

## Code

| Path | Content |
| --- | --- |
| `shared/rules.js` | fields, bonuses, scoring, bonus draw; used by server and browser |
| `server/game.js` | one table as a pure state machine |
| `server/index.js` | HTTP, WebSocket, saving, players who are away |
| `public/` | the page, plain JavaScript without a build step; `dice.js` animates the dice, `sound.js` makes the sounds |
| `server/stats-report.js` | evaluates the anonymous turn statistics |
| `tools/balance.c` | solver that measures the bonuses |

The font Bricolage Grotesque is included under the [SIL Open Font License](public/fonts/LICENSE.txt).

## Licence

[MIT](LICENSE). A private fan project without income; not connected to any board game publisher.

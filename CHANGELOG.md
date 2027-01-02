# Changelog

## 0.25.1 – 2027-01-02

- After too many wrong table codes the right one does not work either for a few minutes. Your own seat always stays open.
- At most 50 connections per address and 30 spectators per table.
- Whoever the host removes is no longer a spectator and cannot come back to that table.
- A table where nobody has played goes 20 minutes after everybody has left. When all places are taken, the one that has been empty longest makes room.
- Docker: read-only file system, no extra rights, limits for memory and processes. The automatic update takes the newest Node image and builds again once a week.

## 0.25.0 – 2027-01-02

- While the bonus die lies there, everybody sees the same: only the die and what it brings. The row with all its sides, the line about who begins and the button that fills are gone. Then the table goes straight on to rolling.
- On a wide window the chat is a window of its own below the dice tray instead of a part of it.
- The Nudge goes round: a 6 can become a 1, and a 1 a 6. The bots know it too.

## 0.24.2 – 2027-01-02

- Chat: the messages lie right above the line to write in instead of at the top of an empty box, and on wide windows the dice tray ends level with the score pad.

## 0.24.1 – 2027-01-02

- Fixed: for guests who had not sat down yet, the lobby was pushed to the bottom of wide windows.
- The music also plays for guests who have not sat down yet. After opening a link or a reload it starts with the first press: browsers do not allow sound before.

## 0.24.0 – 2027-01-02

- The lobby has the same bar at the top as the game: statistics, sound, light or dark, rules and leaving are always in the same place. The links at the bottom of the lobby are gone; the language can be changed in the rules, as in the game.

## 0.23.1 – 2027-01-02

- The statistics of the table begin with a chart as well: the points of everybody from game to game.

## 0.23.0 – 2027-01-02

- The statistics count how often everybody threw a three of a kind, four of a kind, full house, small straight, large straight and Knüffel, in this game and at this table. What counts is what was on the table at the end of the turn, no matter where it was written down.

## 0.22.0 – 2027-01-02

- New: statistics, in the game and in the lobby. "This game" shows the points after each round, how often everybody threw each number, bonus points, the best turn and crossed-out fields. "This table" counts all complete games: wins, average, best game, best turn and Knüffel.
- The background music is on from the start, at 30 %, and already plays in the lobby. Whoever turned it off before does not hear it. The volume can be changed in the lobby too.

## 0.21.0 – 2027-01-02

- The chat is open in the lobby too, from two players on. On a small window it has its own tab, with the number of new messages.
- In the game an empty chat is only the line to write in. It opens with the first message.

## 0.20.0 – 2027-01-02

- On a phone the names and the points of everybody stay in sight at the top of the score pad, with a mark for whoever leads.
- The dice tray no longer jumps: on a wide window it keeps its height, so the button and the chat stay in place, and on a phone it glides.
- While the bonus die lies there for five seconds, the button of the first player fills up. Full means: roll.

## 0.19.0 – 2027-01-02

- The bonus die has a memory instead of a tick list. Nothing is struck through any more, and no face is certain: the same bonus never comes twice in a row, and each time a face comes up its chance is halved. Before, each face came exactly once in rounds 1–6 and once more in rounds 7–12, so the last one was known. The mixed D18 follows the same rule.

## 0.18.2 – 2027-01-02

- The bonus die lies on the table for five seconds after its throw, for everybody. Then it is the turn of the first player, who can only roll from that moment on. The time for the turn starts then, too.

## 0.18.1 – 2027-01-02

- Nudge and Joker can be followed by everybody: the die hops and turns, a tag below it shows the old and the new number, and a line says who did it. The line about the last entry keeps it, too. Bots wait a little longer after it.

## 0.18.0 – 2027-01-02

- Background music: two quiet pieces that take turns, off until you turn it on. The speaker in the game now has two sliders, one for the dice and one for the music, and each can be turned off on its own.

## 0.17.0 – 2027-01-02

- A chat at the table instead of the ready-made phrases. Messages no longer pop up over the game: on a wide window the chat is part of the dice tray, on a phone a button shows how many are new. Nothing of it is saved to disk.
- Volume: the speaker at the top of the game opens a slider. Letting go plays one die, so that you hear how loud it is. The browser remembers the volume.

## 0.16.1 – 2027-01-01

- In the lobby everybody sees the bonus dice to choose from and which one the host has picked, not only the host. On small screens the game is the first tab for everybody.
- A table is deleted after 3 hours without anything happening, also an unfinished game and also when a forgotten tab is still open (before: 6 hours, 48 hours for games, never with an open tab).

## 0.16.0 – 2027-01-01

- Look back after a game: a card with the podium, the best turn, the worst luck, the strongest bonus and how often the lead changed. It can be shared, copied or saved as a picture and never shows the code of the table.

## 0.15.1 – 2027-01-01

- Balance, after 1.86 million simulated games: Pocket Money brings +7 points instead of +6, four of a kind on the blue die +27 instead of +22. Everything else stays.

## 0.15.0 – 2027-01-01

- Bots: the host can put them on free seats in the lobby, as a beginner, normal or pro. They throw the same random dice as everybody, show what they keep, and can win the crown. Their turns stay out of the statistics.
- The start page shows the mixed D18 as the fourth bonus die.
- The server stops at once instead of waiting for the clock of a turn.

## 0.14.0 – 2027-01-01

- The lobby fits into the window without scrolling: table, game and looks side by side, with tabs on smaller screens, and compact on phones.
- The sound follows the animation: one real knock for every die and every hop, at the moment it touches the table.
- The dice on the start page are a picture and there at once. After a reload during a game a picture of the dice stands in until the 3D ones are ready.

## 0.13.3 – 2027-01-01

- Nothing jumps any more while a page loads: the dice have their place from the start, and the simple ones only show up where 3D does not work.

## 0.13.2 – 2027-01-01

- In the lobby the table and the players stay in the middle of the left side while you scroll through the choices.

## 0.13.1 – 2027-01-01

- A new table starts with the random die. The host can still choose another one.

## 0.13.0 – 2027-01-01

- New kind of game: the mixed D18, one die with all 18 faces of the yellow, the red and the blue one. No face comes up twice in a game.
- The lobby is tidier: tiles instead of a long list, everything about the game in one place, and the start button is always in sight.
- The first tap on the start page is no longer lost when it comes before the connection is there.

## 0.12.0 – 2027-01-01

- Real recordings for the dice: they rattle in a cup while you shake them, and roll out on felt when you throw them.

## 0.11.0 – 2027-01-01

- Random bonus die: an ordinary die is thrown at the start, everybody sees it. 1 and 2 bring the yellow die, 3 and 4 the red one, 5 and 6 the blue one.
- Random dice: choose "Random" in the lobby and get another look for your dice in each game.
- The clock of a turn is now the seam of the dice tray: it lights up when half of the time is left, and its stitches go out one by one towards a tag with the seconds.
- The time of a turn starts about three seconds after the bonus die has come to rest, so that everybody can read the bonus first.

## 0.10.0 – 2027-01-01

- After a game the lobby shows who has won how often at this table, with a crown for the most wins. With a tie everybody in front gets the win; playing alone does not count.

## 0.9.2 – 2027-01-01

- The table code is hidden for everybody, also in the address bar and in the title of the tab, until you press it. This replaces the switch for streamer mode. "Share link" copies the link without showing it and is now also in the rules during a game.
- The start page leads back to your table, for example after the tab was closed.
- New tables start with 60 seconds per turn. The host can still choose 30 or 90 seconds or switch it off.

## 0.9.1 – 2027-01-01

- The die in the logo looks like the real dice: rounder corners, light from above, a pressed-in face.

## 0.9.0 – 2027-01-01

- The bonus die throws itself at the start of each round. The host can switch this off in the lobby, then the players throw it themselves, taking turns, as before.
- Time per turn: off, 30, 60 or 90 seconds, set by the host in the lobby. When the time is up, the chosen field is written. If none is chosen, the topmost free field is crossed out. For somebody who lost the connection the table plays the turn instead.

## 0.8.2 – 2027-01-01

- A double click (or double tap) on a field writes the points at once.
- Sharper start page and lobby: the dice are drawn with more pixels, and the panels lie straight, because tilted text and logos look frayed on simple screens. The last die is no longer cut off.

## 0.8.1 – 2027-01-01

- Streamer mode: hides the table code on your screen, in the address bar and in the title of the tab. "Copy link" still works. Switch it on on the start page, in the lobby or in the rules.
- Only the host chooses the background. The own picture of 0.8.0 is gone.

## 0.8.0 – 2027-01-01

- Real 3D dice: round bodies with pressed-in pips, light and shadow. Without WebGL the old dice are shown.
- Everybody chooses their own dice in the lobby: classic, black, walnut, oak, marble, casino or gold. The dice of the player whose turn it is lie on the table, and your choice is remembered for the next game.
- New backgrounds, chosen by the host: card table (default), wooden table, giant die and studio, each in dark and light.
- An own picture as background. It stays on your device, nobody else sees it.
- The score pad shows the bonus points as a line of their own.
- The server sends compressed files.

## 0.7.2 – 2027-01-01

- Two soft notes tell you that it is your turn (not when playing alone, and not when the sound is off).
- On your own turn the stroke through your crossed-out fields is visible again (broken since 0.7.1).

## 0.7.1 – 2027-01-01

- On your turn the free fields of your column light up and the filled ones step back, already before the first roll.

## 0.7.0 – 2027-01-01

- New blue die: extra points while the dice show a combination, in whichever field they are written: three of a kind +10, four of a kind +22, full house +25, small straight +18, large straight +35, Knüffel +100.
- Dark mode, and it is the default. The light table is one click away: on the start page, in the lobby, in the game and in the rules.
- The score pad shows the fixed points next to full house (25), small straight (30), large straight (40) and Knüffel (50).
- Hover over or tap a field with bonus points to see which bonus they come from.
- Everybody sees what was just written: a slip above the dice names the last entry, and the latest entry of every player stays marked on the score pad.

## 0.6.0 – 2027-01-01

- New look: a kitchen table with an oilcloth, a printed score pad, a leather dice tray and the table code on a beer mat.
- Every player has an own pen and handwriting, and crossed-out fields are really crossed out.
- The bonus dice are shown as paper nets on the start page.
- Softer sound: dull knocks on felt, quieter and fewer of them.
- The shared link says knüffel.app instead of xn--knffel-4ya.app.
- Safari engine (WebKit): dice no longer go blank for a moment at the end of a throw.
- `tools/simulate.js`: bots play complete games to check the balance.

## 0.5.2 – 2027-01-01

- Safari engine (WebKit): the grey dice before the first roll no longer miss some of their faces.

## 0.5.1 – 2027-01-01

- Holding the roll button on a phone: a moving finger no longer scrolls the page and swallows the throw, and the dice go from shaking into the throw without a jump.
- A slightly long tap counts as a tap; the shaking starts a moment later.

## 0.5.0 – 2027-01-01

- A second bonus die: the red one, with Joker, Knüffel Hunt, Top Heavy and Bottom Heavy.
- The host chooses before the start: yellow die, red die, random, or Classic.
- The dice are solid: no more gaps at the corners.
- Buttons below a die always react; for some numbers the turned die could swallow the click.
- New browser tab icon from the logo.

## 0.4.2 – 2027-01-01

- The die in the logo smiles again, and winks while the mouse is over it.

## 0.4.1 – 2027-01-01

- The die in the logo winks, and grins while the mouse is over it.

## 0.4.0 – 2027-01-01

- English: the page follows the browser language (German browsers get German, all others English) and has a switch. Everyone at a table sees their own language.
- New logo: the ü is a smiling yellow die.
- New README with pictures made from the real page (`tools/pictures.mjs`).

## 0.3.0 – 2027-01-01

- Classic mode: the game without the bonus die, chosen in the lobby.
- Anonymous turn statistics to check the balance with real games, described on the privacy page.

## 0.2.0 – 2027-01-01

- The bonus die is now thrown by the players themselves, in turn at the start of each round, and its bonus counts for everybody.
- 3D dice with a real throw: hold to shake, let go to throw, with sound (can be switched off) and vibration.
- The effect of the bonus is visible: yellow sixth die, yellow dots for extra rolls, bonus points on the button.
- Open pages reload themselves after a server update. Running games from 0.1.0 can be finished.

## 0.1.0 – 2027-01-01

- First version: multiplayer tables for 1–6 players, bonus die with six balanced bonuses, spectators, reactions, rematch.

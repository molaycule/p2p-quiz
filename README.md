# P2P Quiz

A multiplayer quiz you play in the terminal with people on the same network. There is no server: the host's machine
runs the quiz and players connect to it directly over [Hyperswarm](https://docs.pears.com/p2p/), the
peer-to-peer networking layer behind Pear apps. Connections are end-to-end encrypted.

## Setup

Needs Node.js 18 or newer. On every machine that will play:

```bash
npm install
```

Optionally, run `npm link` once to get a `p2p-quiz` command that works from any folder
(`p2p-quiz host`, `p2p-quiz join …`). The examples below use `node quiz.js`, which works from this folder.

## Play

**Host** (the machine everyone looks at, like a projector screen):

```bash
node quiz.js host
```

It prints a room code such as `K7QX2M@192.168.1.23`. Tell the players.

**Players**, on the same Wi-Fi or LAN:

```bash
node quiz.js join K7QX2M@192.168.1.23 --name Ada
```

When everyone is in, the host presses **Enter**. Each question shows four choices; players type `A`–`D`
(or `1`–`4`) and press Enter. A correct answer scores 500 points plus up to 500 more for speed. The scoreboard
is shown after every question and the final standings at the end.

### Host options

| Option | Default | What it does |
|---|---|---|
| `--rounds <n>` | 10 | Number of questions |
| `--time <s>` | 20 | Seconds per question |
| `--questions <file>` | `questions.json` | Use your own question bank |
| `--start-at <n>` | | Start automatically once *n* players are in |
| `--internet` | off | Use the public DHT so friends can join from anywhere, with a code like `K7QX2M` |
| `--ip <address>` | detected | Local address to advertise, if the detected one is wrong |
| `--code <code>` | random | Choose the room code |

Players can add `--bot` to answer randomly by themselves, which is handy for trying a game alone:

```bash
node quiz.js join K7QX2M@192.168.1.23 --bot
```

## Your own questions

A JSON array; `answer` is the index of the correct choice (choices are shuffled during the game):

```json
[
  { "q": "What is the capital of Australia?", "choices": ["Canberra", "Sydney", "Melbourne", "Perth"], "answer": 0 }
]
```

## How it works

- **Local network mode (default).** The host starts a small private HyperDHT (3 nodes) inside its own process
  on UDP port 49800, and the address after `@` in the room code tells players where to find it. So the game
  works with no internet connection. If 49800 is busy, another port is picked and included in the code.
- **Finding each other.** The room code is hashed into a 32-byte Hyperswarm topic. The host announces itself on
  that topic and players look it up, so players connect only to the host, never to each other.
- **Fair play.** The host keeps the correct answers, the clock and the scores. Players receive only the question
  and the choices, and an answer that arrives after the deadline is ignored.
- **Dropped connections.** Hyperswarm reconnects on its own. A player who rejoins from the same running
  process keeps their score, and anyone who joins mid-game plays from the next question.

| File | Role |
|---|---|
| `quiz.js` | Command line entry point |
| `lib/host.js` | Lobby, question loop, scoring |
| `lib/player.js` | Joining, answering, showing results |
| `lib/net.js` | Room codes, topics, the LAN DHT, the JSON message wire |
| `lib/ui.js` | Terminal formatting |
| `questions.json` | 24 general-knowledge questions |

## Troubleshooting

- **A player is stuck on "Still looking…".** Check the code including the part after `@`, and that the player
  is on the same network. Some guest and office Wi-Fi blocks devices from talking to each other; if so, use
  `--internet`.
- **macOS asks whether to accept incoming connections for `node`** on the host. Allow it, or players can't reach
  the host.
- **The wrong address is in the room code** (e.g. a VPN or Docker interface). Restart the host with
  `--ip <your Wi-Fi address>`.

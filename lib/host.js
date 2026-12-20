// The host runs the quiz: it owns the questions, the clock and the scores.
// Players only ever see a question's choices, never which one is correct.
import Hyperswarm from 'hyperswarm'
import b4a from 'b4a'
import readline from 'node:readline'
import { topicFor, newRoomCode, startLanDht, lanAddress, formatJoinCode, wire } from './net.js'
import { c, LETTERS, formatQuestion, formatScores, clean } from './ui.js'

const REVEAL_MS = 5000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function shuffle (arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Shuffle both the question order and each question's choices.
function prepareRound (bank, rounds) {
  return shuffle(bank).slice(0, rounds).map(({ q, choices, answer }) => {
    const order = shuffle(choices.map((_, i) => i))
    return { text: q, choices: order.map((i) => choices[i]), correct: order.indexOf(answer) }
  })
}

export async function runHost ({ bank, rounds, seconds, internet, ip, code, startAt }) {
  code = (code || newRoomCode()).toUpperCase()
  const questions = prepareRound(bank, rounds)

  let lan = null
  if (!internet) {
    const host = ip || lanAddress()
    if (!host) throw new Error('No local network address found. Pass --ip <address> or use --internet.')
    lan = await startLanDht({ host })
  }

  const swarm = new Hyperswarm(lan ? { bootstrap: lan.bootstrap } : {})
  const players = new Map() // remote public key (hex) -> player
  let phase = 'lobby'
  let current = null // { index, msg, deadline, answers: Map }

  const standings = () => [...players.values()]
    .sort((a, b) => b.score - a.score)
    .map(({ name, score, connected }) => ({ name, score, connected }))
  const connected = () => [...players.values()].filter((p) => p.connected)
  const broadcast = (msg) => { for (const p of connected()) p.send(msg) }
  const lobbyNames = () => connected().map((p) => p.name)

  let onAnswer = () => {}
  let onPlayersChanged = () => {}

  swarm.on('connection', (socket, info) => {
    const id = b4a.toString(info.publicKey, 'hex')
    socket.on('error', () => {})
    const send = wire(socket, (msg) => {
      if (msg.type === 'hello') return hello(msg)
      if (msg.type === 'answer') return answer(msg)
    })

    function hello (msg) {
      let player = players.get(id)
      if (player) { // same peer reconnecting: keep its score
        player.send = send
        player.connected = true
        player.socket?.destroy()
        player.socket = socket
      } else {
        let name = clean(msg.name) || 'Player'
        const taken = new Set([...players.values()].map((p) => p.name.toLowerCase()))
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${clean(msg.name, 13) || 'Player'}-${n}`
        player = { id, name, score: 0, connected: true, send, socket }
        players.set(id, player)
      }
      send({ type: 'welcome', name: player.name, phase, players: lobbyNames(), total: questions.length })
      if (phase === 'question' && current && !current.answers.has(id)) {
        send({ ...current.msg, seconds: Math.max(1, Math.round((current.deadline - Date.now()) / 1000)) })
      }
      broadcast({ type: 'lobby', players: lobbyNames() })
      log(`${c.green('+')} ${c.bold(player.name)} joined ${c.dim(`(${connected().length} connected)`)}`)
      onPlayersChanged()
    }

    function answer (msg) {
      const player = players.get(id)
      if (!player || phase !== 'question' || !current) return
      if (msg.index !== current.index || current.answers.has(id)) return
      const choice = Number(msg.choice)
      if (!Number.isInteger(choice) || choice < 0 || choice >= current.msg.choices.length) return
      if (Date.now() > current.deadline) return
      current.answers.set(id, { choice, at: Date.now() })
      onAnswer()
    }

    socket.on('close', () => {
      const player = players.get(id)
      if (!player || player.socket !== socket) return
      player.connected = false
      log(`${c.red('-')} ${player.name} left`)
      if (phase === 'lobby') broadcast({ type: 'lobby', players: lobbyNames() })
      onPlayersChanged()
      onAnswer()
    })
  })

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false })
  const log = (s) => console.log(s)

  let shuttingDown = false
  async function shutdown (exitCode = 0) {
    if (shuttingDown) return
    shuttingDown = true
    rl.close()
    await swarm.destroy().catch(() => {})
    if (lan) await lan.destroy().catch(() => {})
    process.exit(exitCode)
  }
  process.on('SIGINT', () => shutdown(0))

  // Server-only: players connect to the host, never to each other.
  const discovery = swarm.join(topicFor(code), { server: true, client: false })
  await discovery.flushed()

  const joinCode = formatJoinCode(code, lan && lan.bootstrap)
  log('')
  log(c.bold(c.magenta('  P2P QUIZ  ')) + c.dim(lan ? 'local network mode' : 'internet mode (public DHT)'))
  log(`  Room code: ${c.bold(c.cyan(joinCode))}`)
  log(`  Players join with: ${c.bold(`p2p-quiz join ${joinCode} --name <you>`)}`)
  log(c.dim(`  ${questions.length} question${questions.length === 1 ? '' : 's'}, ${seconds}s each`))
  log('')

  // ── Lobby ────────────────────────────────────────────────────────────
  await new Promise((resolve) => {
    const tryStart = (manual) => {
      const n = connected().length
      if (manual && n === 0) return log(c.yellow('  Nobody has joined yet.'))
      if (manual || (startAt && n >= startAt)) {
        rl.off('line', onLine)
        onPlayersChanged = () => {}
        resolve()
      }
    }
    const onLine = () => tryStart(true)
    rl.on('line', onLine)
    onPlayersChanged = () => tryStart(false)
    log(startAt ? c.dim(`  Waiting for ${startAt} player(s)… (or press Enter to start now)`) : c.dim('  Waiting for players… press Enter to start.'))
  })

  // ── Questions ────────────────────────────────────────────────────────
  for (let index = 0; index < questions.length; index++) {
    const q = questions[index]
    const msg = { type: 'question', index, total: questions.length, text: q.text, choices: q.choices, seconds }
    current = { index, msg, deadline: Date.now() + seconds * 1000, started: Date.now(), answers: new Map() }
    phase = 'question'
    broadcast(msg)
    log(formatQuestion(msg))

    await new Promise((resolve) => {
      const timer = setTimeout(done, current.deadline - Date.now())
      onAnswer = () => {
        const waiting = connected().filter((p) => !current.answers.has(p.id)).length
        if (waiting === 0 && connected().length > 0) done()
      }
      function done () {
        clearTimeout(timer)
        onAnswer = () => {}
        resolve()
      }
    })

    // Score: 500 for a correct answer plus up to 500 more for speed.
    phase = 'reveal'
    const results = new Map()
    for (const [id, { choice, at }] of current.answers) {
      const player = players.get(id)
      const right = choice === q.correct
      const speed = 1 - Math.min(1, (at - current.started) / (seconds * 1000))
      const gained = right ? 500 + Math.round(500 * speed) : 0
      player.score += gained
      results.set(id, { choice, right, gained })
    }

    const scores = standings()
    const correctCount = [...results.values()].filter((r) => r.right).length
    log(`  ${c.green('✔')} ${c.bold(LETTERS[q.correct])} ${q.choices[q.correct]}  ${c.dim(`${correctCount}/${connected().length} got it`)}`)
    log(formatScores(scores, { limit: 5 }))

    for (const p of connected()) {
      const r = results.get(p.id)
      p.send({
        type: 'reveal',
        index,
        correct: q.correct,
        correctText: q.choices[q.correct],
        yourChoice: r ? r.choice : null,
        right: r ? r.right : false,
        gained: r ? r.gained : 0,
        rank: 1 + scores.filter((s) => s.score > p.score).length, // ties share a rank
        scores,
        last: index === questions.length - 1
      })
    }
    await sleep(index === questions.length - 1 ? 1000 : REVEAL_MS)
  }

  // ── Final ────────────────────────────────────────────────────────────
  phase = 'final'
  const final = standings()
  broadcast({ type: 'final', scores: final })
  log('')
  log(c.bold(c.magenta('  FINAL STANDINGS')))
  log(formatScores(final))
  log('')
  await sleep(1500) // let the final message reach everyone
  await shutdown(0)
}

// A player finds the host by room code, then answers questions from the keyboard.
import Hyperswarm from 'hyperswarm'
import readline from 'node:readline'
import { topicFor, parseJoinCode, wire } from './net.js'
import { c, LETTERS, formatQuestion, formatScores } from './ui.js'

export async function runPlayer ({ joinCode, name, bot }) {
  const { code, bootstrap } = parseJoinCode(joinCode)
  const swarm = new Hyperswarm(bootstrap ? { bootstrap } : {})
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false })
  const log = (s) => console.log(s)

  let me = name
  let send = null
  let open = null // { index, timers } while a question accepts answers
  let everConnected = false
  let finished = false

  async function shutdown (exitCode = 0) {
    rl.close()
    await swarm.destroy().catch(() => {})
    process.exit(exitCode)
  }
  process.on('SIGINT', () => shutdown(0))

  function closeQuestion () {
    if (!open) return
    for (const t of open.timers) clearTimeout(t)
    open = null
  }

  function submit (choice) {
    if (!open || !send) return
    send({ type: 'answer', index: open.index, choice })
    log(c.dim(`  Locked in ${LETTERS[choice]}. Waiting for the others…`))
    closeQuestion()
  }

  rl.on('line', (line) => {
    if (bot) return
    const key = line.trim().toUpperCase()
    if (!key) return
    if (!open) return log(c.dim('  No question open right now.'))
    const choice = LETTERS.indexOf(key) !== -1 ? LETTERS.indexOf(key) : Number(key) - 1
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return log(c.yellow('  Type A, B, C or D (or 1-4) and press Enter.'))
    submit(choice)
  })

  function onMessage (msg) {
    switch (msg.type) {
      case 'welcome':
        me = msg.name
        log(`${c.green('✔')} Joined as ${c.bold(c.cyan(me))}. ${msg.phase === 'lobby' ? 'Waiting for the host to start…' : 'Game in progress, you are in from the next question.'}`)
        break
      case 'lobby':
        log(c.dim(`  In the room: ${msg.players.join(', ')}`))
        break
      case 'question': {
        closeQuestion()
        log(formatQuestion(msg))
        const timers = []
        if (msg.seconds > 6) timers.push(setTimeout(() => open && log(c.yellow('  5 seconds left!')), (msg.seconds - 5) * 1000))
        timers.push(setTimeout(() => { if (open) { log(c.red("  Time's up!")); closeQuestion() } }, msg.seconds * 1000))
        if (bot) {
          const delay = 500 + Math.random() * Math.min(4000, msg.seconds * 500)
          timers.push(setTimeout(() => submit(Math.floor(Math.random() * msg.choices.length)), delay))
        } else {
          log(c.dim('  Your answer (A-D):'))
        }
        open = { index: msg.index, timers }
        break
      }
      case 'reveal': {
        closeQuestion()
        const answer = `${LETTERS[msg.correct]} ${msg.correctText}`
        if (msg.yourChoice === null) log(`  ${c.yellow('⌛ No answer.')} It was ${c.bold(answer)}.`)
        else if (msg.right) log(`  ${c.green('✔ Correct!')} ${c.bold(`+${msg.gained}`)}`)
        else log(`  ${c.red('✘ Wrong.')} It was ${c.bold(answer)}.`)
        log(c.dim(`  You are #${msg.rank} of ${msg.scores.length}.`))
        if (!msg.last) log(formatScores(msg.scores, { highlight: me, limit: 5 }))
        break
      }
      case 'final': {
        closeQuestion()
        finished = true
        const mine = msg.scores.find((s) => s.name === me)?.score ?? 0
        const rank = 1 + msg.scores.filter((s) => s.score > mine).length
        log('')
        log(c.bold(c.magenta('  FINAL STANDINGS')))
        log(formatScores(msg.scores, { highlight: me }))
        log('')
        log(rank === 1 ? c.bold(c.green('  🏆 You won!')) : `  You finished #${rank}.`)
        setTimeout(() => shutdown(0), 500)
        break
      }
    }
  }

  swarm.on('connection', (socket) => {
    socket.on('error', () => {})
    if (send) return socket.destroy() // already talking to the host
    everConnected = true
    send = wire(socket, onMessage)
    socket.on('close', () => {
      send = null
      closeQuestion()
      if (!finished) log(c.yellow('  Lost the host. Trying to reconnect…'))
    })
    send({ type: 'hello', name: me })
  })

  log(c.dim(`Looking for room ${code}${bootstrap ? ` on ${bootstrap[0].host}` : ''}…`))
  // Client-only: we look for the host, we don't announce ourselves.
  swarm.join(topicFor(code), { server: false, client: true })
  setTimeout(() => {
    if (!everConnected) log(c.yellow('  Still looking… check the room code, and that you are on the same network as the host.'))
  }, 15000)
}

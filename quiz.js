#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import { runHost } from './lib/host.js'
import { runPlayer } from './lib/player.js'

const USAGE = `
Peer-to-peer quiz over Hyperswarm

  p2p-quiz host [options]              Start a room and run the quiz
    --rounds <n>       Questions to ask (default 10)
    --time <seconds>   Seconds per question (default 20)
    --questions <file> Your own question bank (JSON, see questions.json)
    --start-at <n>     Start automatically once n players have joined
    --internet         Use the public DHT so players can join from anywhere
    --ip <address>     Local address to advertise (default: detected)
    --code <code>      Pick the room code instead of a random one

  p2p-quiz join <ROOM-CODE> [options]
    --name <name>      Your display name (default: your user name)
    --bot              Answer randomly by itself (for testing)
`

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    rounds: { type: 'string', default: '10' },
    time: { type: 'string', default: '20' },
    questions: { type: 'string' },
    'start-at': { type: 'string' },
    internet: { type: 'boolean', default: false },
    ip: { type: 'string' },
    code: { type: 'string' },
    name: { type: 'string' },
    bot: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false }
  }
})

function loadBank (file) {
  const url = file ? file : new URL('./questions.json', import.meta.url)
  const bank = JSON.parse(readFileSync(url, 'utf8'))
  if (!Array.isArray(bank) || bank.length === 0) throw new Error('Question bank must be a non-empty JSON array')
  bank.forEach((item, i) => {
    const ok = item && typeof item.q === 'string' && Array.isArray(item.choices) &&
      item.choices.length >= 2 && item.choices.length <= 4 &&
      Number.isInteger(item.answer) && item.answer >= 0 && item.answer < item.choices.length
    if (!ok) throw new Error(`Question #${i + 1} needs "q", 2-4 "choices" and an "answer" index`)
  })
  return bank
}

const positiveInt = (v, flag) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new Error(`${flag} must be a whole number above 0`)
  return n
}

try {
  const [command, arg] = positionals
  if (values.help || !command) {
    console.log(USAGE)
  } else if (command === 'host') {
    await runHost({
      bank: loadBank(values.questions),
      rounds: positiveInt(values.rounds, '--rounds'),
      seconds: positiveInt(values.time, '--time'),
      startAt: values['start-at'] ? positiveInt(values['start-at'], '--start-at') : null,
      internet: values.internet,
      ip: values.ip,
      code: values.code
    })
  } else if (command === 'join') {
    if (!arg) throw new Error('Give the room code shown by the host, e.g. p2p-quiz join K7QX2M@192.168.1.23')
    const name = values.name || (values.bot ? `Bot-${Math.floor(Math.random() * 900 + 100)}` : os.userInfo().username)
    await runPlayer({ joinCode: arg, name, bot: values.bot })
  } else {
    throw new Error(`Unknown command "${command}"\n${USAGE}`)
  }
} catch (err) {
  console.error(`Error: ${err.message}`)
  process.exit(1)
}

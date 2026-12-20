// Minimal terminal styling. Colors switch off when output isn't a TTY or NO_COLOR is set.
const on = process.stdout.isTTY && !process.env.NO_COLOR
const wrap = (code) => (s) => on ? `\x1b[${code}m${s}\x1b[0m` : String(s)

export const c = {
  bold: wrap(1),
  dim: wrap(2),
  red: wrap(31),
  green: wrap(32),
  yellow: wrap(33),
  blue: wrap(34),
  magenta: wrap(35),
  cyan: wrap(36)
}

export const LETTERS = ['A', 'B', 'C', 'D']
const CHOICE_COLORS = [c.red, c.blue, c.yellow, c.green]

export function formatQuestion ({ index, total, text, choices, seconds }) {
  const lines = [
    '',
    c.dim(`── Question ${index + 1} of ${total} ── ${seconds}s ──`),
    c.bold(text),
    ...choices.map((choice, i) => `  ${CHOICE_COLORS[i](c.bold(LETTERS[i]))}  ${choice}`)
  ]
  return lines.join('\n')
}

export function formatScores (scores, { highlight, limit = 10 } = {}) {
  const medals = ['🥇', '🥈', '🥉']
  return scores.slice(0, limit).map((p, i) => {
    const rank = medals[i] || `${String(i + 1).padStart(2)}.`
    const line = `  ${rank} ${p.name.padEnd(16)} ${String(p.score).padStart(6)}${p.connected === false ? c.dim(' (left)') : ''}`
    return p.name === highlight ? c.cyan(c.bold(line)) : line
  }).join('\n')
}

export function clean (str, max = 16) {
  return String(str ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, max)
}

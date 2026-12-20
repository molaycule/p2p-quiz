// Networking helpers: room codes, topics, and a self-hosted LAN DHT.
import DHT from 'hyperdht'
import crypto from 'hypercore-crypto'
import b4a from 'b4a'
import os from 'node:os'  
import { StringDecoder } from 'node:string_decoder'

// Not HyperDHT's default (49737), which Keet and other Holepunch apps already use.
// If this port is busy too, the DHT picks another and the printed room code includes it.
export const LAN_PORT = 49800
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L

export function newRoomCode (length = 6) {
  const bytes = crypto.randomBytes(length)
  let code = ''
  for (const b of bytes) code += ALPHABET[b % ALPHABET.length]
  return code
}

// Everyone who knows the room code derives the same 32-byte Hyperswarm topic.
export function topicFor (code) {
  return crypto.hash(b4a.from('p2p-quiz/v1/' + code.toUpperCase()))
}

// First non-internal IPv4 address, e.g. 192.168.1.23
export function lanAddress () {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address
    }
  }
  return null
}

// Join codes look like "K7QX2M" (internet mode) or "K7QX2M@192.168.1.23[:port]" (LAN mode).
export function parseJoinCode (str) {
  const [code, addr] = String(str).trim().split('@')
  if (!/^[A-Z0-9]{4,12}$/i.test(code)) throw new Error(`"${str}" is not a valid room code`)
  if (!addr) return { code: code.toUpperCase(), bootstrap: null }
  const [host, port] = addr.split(':')
  return { code: code.toUpperCase(), bootstrap: [{ host, port: Number(port) || LAN_PORT }] }
}

export function formatJoinCode (code, bootstrap) {
  if (!bootstrap) return code
  const { host, port } = bootstrap[0]
  return port === LAN_PORT ? `${code}@${host}` : `${code}@${host}:${port}`
}

// A tiny private DHT that runs inside the host process, so the game needs no
// internet: players bootstrap from the host's LAN address instead of the public DHT.
export async function startLanDht ({ host, port = LAN_PORT, size = 3 }) {
  const bindHost = host === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0'
  const nodes = []
  const first = new DHT({ ephemeral: false, firewalled: false, bootstrap: [], port, host: bindHost })
  await first.fullyBootstrapped()
  nodes.push(first)
  const bootstrap = [{ host, port: first.address().port }]
  while (nodes.length < size) {
    const node = new DHT({ ephemeral: false, firewalled: false, bootstrap, host: bindHost })
    await node.fullyBootstrapped()
    nodes.push(node)
  }
  return {
    bootstrap,
    async destroy () {
      for (let i = nodes.length - 1; i >= 0; i--) await nodes[i].destroy()
    }
  }
}

// Newline-delimited JSON over an encrypted Hyperswarm socket.
export function wire (socket, onMessage) {
  const decoder = new StringDecoder('utf8')
  let buf = ''
  socket.on('data', (chunk) => {
    buf += decoder.write(chunk)
    let i
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      if (!line.trim()) continue
      let msg
      try { msg = JSON.parse(line) } catch { continue }
      if (msg && typeof msg.type === 'string') onMessage(msg)
    }
    if (buf.length > 64 * 1024) socket.destroy() // misbehaving peer
  })
  return (msg) => {
    if (!socket.destroyed) socket.write(JSON.stringify(msg) + '\n')
  }
}

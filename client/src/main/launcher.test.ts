// H67: the client starts the local server when it opens and stops it when it closes. The server's process is replaced
// here by a stand-in that says lines and ends when told; its answers to /api/health by a list of what each question
// hears. The settings file and the logs are real files in a temporary folder.
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerState } from '../shared/bridge'
import { DEFAULT_PORT, environmentFor, Launcher, openLog, probe, readSettings, type Probe } from './launcher'

class FakeChild extends EventEmitter {
  pid = 4242
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  stdinClosed = false
  stopsWhenInputCloses = true
  stdin = Object.assign(new EventEmitter(), {
    end: () => {
      this.stdinClosed = true
      if (this.stopsWhenInputCloses) setTimeout(() => this.finish(0), 1)
    },
  })

  say(text: string): void {
    this.stderr.emit('data', Buffer.from(text))
  }

  finish(code: number | null): void {
    if (this.exitCode !== null || this.signalCode !== null) return
    if (code === null) this.signalCode = 'SIGKILL'
    else this.exitCode = code
    this.emit('exit', code, null)
    this.emit('close', code, null)
  }
}

let root: string
let python: string
let child: FakeChild
let spawned: Array<{ command: string; args: readonly string[]; options: SpawnOptions }>
let answers: Probe[] // what each question to /api/health hears; the last is heard from then on
let forced: number[]
let databaseStops: number
let logged: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mbs-launcher-'))
  python = join(root, 'env', 'python.exe').replaceAll('\\', '/')
  mkdirSync(join(root, 'env'))
  writeFileSync(python, '')
  mkdirSync(join(root, 'local'))
  writeFileSync(join(root, 'local', 'server.toml'),
    `# Machine-specific settings of the server (server/README.md); git-ignored.\r\nserver_port = 55433\r\n` +
    `server_python = "${python}"\r\n`)
  child = new FakeChild()
  spawned = []
  answers = ['none', 'none', 'ours']
  forced = []
  databaseStops = 0
  logged = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function launcher(external?: string): Launcher {
  return new Launcher({
    root,
    external,
    spawn: (command, args, options) => {
      spawned.push({ command, args, options })
      return child as unknown as ChildProcess
    },
    probe: async () => (answers.length > 1 ? answers.shift()! : answers[0]!),
    forceStop: async (pid) => {
      forced.push(pid)
      child.finish(1) // taskkill /F ends a process with exit code 1
    },
    stopDatabase: async () => {
      databaseStops += 1
    },
    openLog: () => ({ path: join(root, 'local', 'logs', 'server-1.log'), write: (chunk) => logged.push(chunk.toString()), end: () => undefined }),
    limits: { start: 300, stop: 40, poll: 2 },
  })
}

function phases(started: Launcher): ServerState[] {
  const seen: ServerState[] = []
  started.onChange((state) => seen.push(state))
  return seen
}

describe('the settings it starts the server with', () => {
  it('reads the python and the port that setup writes, and stops at a table', () => {
    expect(readSettings('server_port = 55500\r\nserver_python = "C:/envs/multimodal-server/python.exe"  # H67\r\n'))
      .toEqual({ python: 'C:/envs/multimodal-server/python.exe', port: 55500 })
    expect(readSettings(null)).toEqual({ python: null, port: DEFAULT_PORT })
    expect(readSettings('# server_python = "<the multimodal-server environment>/python.exe"\nserver_port = 99999\n'))
      .toEqual({ python: null, port: DEFAULT_PORT })
    expect(readSettings("[other]\nserver_python = 'C:/x/python.exe'\n").python).toBeNull()
  })

  it('puts the environment first on PATH, under one name whatever its case', () => {
    const env = environmentFor('C:/envs/multimodal-server/python.exe', { Path: 'C:\\Windows', HOME: 'h' })
    expect(Object.keys(env).filter((key) => key.toUpperCase() === 'PATH')).toEqual(['PATH'])
    const parts = env.PATH!.split(';')
    expect(parts[0]).toMatch(/multimodal-server$/)
    expect(parts).toContain(join('C:/envs/multimodal-server', 'Library', 'bin'))
    expect(parts.at(-1)).toBe('C:\\Windows')
    expect(env.PYTHONUNBUFFERED).toBe('1')
    expect(env.HOME).toBe('h')
  })

  it('tells this system’s server from a free port, another program and silence', async () => {
    const answering = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
    expect(await probe('http://127.0.0.1:55433', answering(200, { status: 'ok' }))).toBe('ours')
    expect(await probe('http://127.0.0.1:55433', answering(404, { detail: 'Not Found' }))).toBe('other')
    const refused = (async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    }) as unknown as typeof fetch
    expect(await probe('http://127.0.0.1:55433', refused)).toBe('none')
    const late = (async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    }) as unknown as typeof fetch
    expect(await probe('http://127.0.0.1:55433', late)).toBe('silent')
  })

  it('keeps the ten newest logs of the server’s output', async () => {
    const folder = join(root, 'local', 'logs')
    mkdirSync(folder)
    for (let day = 10; day < 22; day += 1) writeFileSync(join(folder, `server-202611${day}-120000.log`), '')
    const log = openLog(root, new Date('2026-12-04T17:05:12Z'))
    log.end()
    await new Promise((resolve) => setTimeout(resolve, 50)) // the file closes before the folder goes
    const left = readdirSync(folder).sort()
    expect(left).toHaveLength(10)
    expect(left.at(-1)).toBe('server-20261204-170512.log')
    expect(left[0]).toBe('server-20261113-120000.log')
  })
})

describe('starting the server', () => {
  it('starts it hidden, holds its input, and is ready once it answers', async () => {
    const started = launcher()
    const seen = phases(started)
    expect(started.state).toEqual({ phase: 'starting', managed: true })
    await started.start()
    expect(spawned).toHaveLength(1)
    expect(spawned[0]!.command).toBe(python)
    expect(spawned[0]!.args).toEqual(['-m', 'mbs', 'serve', '--stop-when-stdin-closes'])
    expect(spawned[0]!.options).toMatchObject({ cwd: join(root, 'server'), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    expect(seen.map((state) => state.phase)).toEqual(['starting', 'ready'])
    expect(started.state).toEqual({ phase: 'ready', managed: true })
    expect(started.owned).toBe(true)
    await started.start() // a server that answers is not started again
    expect(spawned).toHaveLength(1)
  })

  it('uses a server that already answers and leaves it running', async () => {
    answers = ['ours']
    const started = launcher()
    await started.start()
    expect(spawned).toHaveLength(0)
    expect(started.state).toEqual({ phase: 'ready', managed: true })
    expect(started.owned).toBe(false)
    await started.stop()
    expect(child.stdinClosed).toBe(false)
  })

  it('uses a server started by hand even when the settings name no python, or a missing one', async () => {
    writeFileSync(join(root, 'local', 'server.toml'), 'server_port = 55433\n')
    answers = ['ours']
    const started = launcher()
    await started.start()
    expect(started.state).toEqual({ phase: 'ready', managed: true })
    writeFileSync(join(root, 'local', 'server.toml'), `server_python = "${root}/nowhere/python.exe"\n`.replaceAll('\\', '/'))
    const again = launcher()
    await again.start()
    expect(again.state).toEqual({ phase: 'ready', managed: true })
    expect(spawned).toHaveLength(0)
    expect(again.owned).toBe(false)
  })

  it('never starts one while MBS_SERVER_URL names the server', async () => {
    const started = launcher('http://127.0.0.1:61000')
    expect(started.url).toBe('http://127.0.0.1:61000')
    expect(started.state).toEqual({ phase: 'ready', managed: false })
    await started.start()
    expect(spawned).toHaveLength(0)
  })

  it('says that the system is not set up when no python is named, or the one named is missing', async () => {
    writeFileSync(join(root, 'local', 'server.toml'), 'server_port = 55433\n')
    const started = launcher()
    await started.start()
    expect(started.state).toMatchObject({ phase: 'failed', failure: 'not_set_up' })
    writeFileSync(join(root, 'local', 'server.toml'), `server_python = "${root}/nowhere/python.exe"\n`.replaceAll('\\', '/'))
    await started.start()
    expect(started.state).toMatchObject({ phase: 'failed', failure: 'not_set_up' })
    expect(spawned).toHaveLength(0)
  })

  it('says when another program answers on the port', async () => {
    answers = ['other']
    const started = launcher()
    await started.start()
    expect(started.state).toEqual({ phase: 'failed', managed: true, failure: 'port_taken', port: 55433 })
    expect(spawned).toHaveLength(0)
  })

  it('keeps the last lines of a server that ended while starting, with its log', async () => {
    answers = ['none']
    const started = launcher()
    const run = started.start()
    await vi.waitFor(() => expect(spawned).toHaveLength(1))
    child.say('INFO mbs: starting\r\nnot started: another server runs on this PC, or is still stopping\r\n')
    child.finish(1)
    await run
    expect(started.state).toMatchObject({ phase: 'failed', failure: 'exited', log: join(root, 'local', 'logs', 'server-1.log') })
    expect(started.state.lines).toEqual(['INFO mbs: starting', 'not started: another server runs on this PC, or is still stopping',
      'The server ended with exit code 1.'])
    expect(logged.join('')).toContain('another server runs')
    expect(started.owned).toBe(false)
  })

  it('stops a server that never answers, and says so', async () => {
    answers = ['none']
    const started = launcher()
    await started.start()
    expect(child.stdinClosed).toBe(true)
    expect(started.state).toMatchObject({ phase: 'failed', failure: 'timeout' })
    expect(started.owned).toBe(false)
  })

  it('says when the server it started stops on its own, and starts it again when asked', async () => {
    const started = launcher()
    await started.start()
    child.say('Traceback: something broke\n')
    child.finish(1)
    expect(started.state).toMatchObject({ phase: 'failed', failure: 'stopped' })
    child = new FakeChild()
    answers = ['none', 'ours']
    await started.start()
    expect(spawned).toHaveLength(2)
    expect(started.state).toEqual({ phase: 'ready', managed: true })
  })
})

describe('stopping the server', () => {
  it('closes its input and waits for it to stop', async () => {
    const started = launcher()
    await started.start()
    await started.stop()
    expect(child.stdinClosed).toBe(true)
    expect(forced).toEqual([])
    expect(databaseStops).toBe(0)
    expect(started.owned).toBe(false)
    expect(started.state.phase).toBe('ready') // a stop asked for is no failure
  })

  it('ends one that does not stop in time, then stops PostgreSQL', async () => {
    const started = launcher()
    await started.start()
    child.stopsWhenInputCloses = false
    await started.stop()
    expect(forced).toEqual([4242])
    expect(databaseStops).toBe(1)
    expect(started.owned).toBe(false)
  })
})

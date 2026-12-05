// H67: the client starts the local server when it opens and stops it when it closes (specification, section 3).
//
// Two settings of local/server.toml, which `python -m mbs setup` writes, say how: the server environment's python.exe
// and the server's port. A server that already answers there, started by hand as during development, is used and left
// running. Otherwise the client starts one, hidden, with its output in local/logs/, and holds its standard input open:
// the server stops when that input closes (server/mbs/lifetime.py), so it stops with the client however the client
// ends. On quitting the client closes the input and waits for the server to stop; one that does not stop in time is
// ended with its children, and PostgreSQL is stopped by `python -m mbs db stop`.
//
// Measured on 2026-12-04 on this PC: the server answered 2.2 s after it was started with PostgreSQL stopped, and
// stopped 0.9 s after its input closed, PostgreSQL included; a second one, started while the first was still stopping,
// waited for it and answered after 2.0 s.
import { execFile, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import type { ServerFailure, ServerState } from '../shared/bridge'

export const DEFAULT_PORT = 55433
// How long a start may take before the client gives up (a server waits up to 30 s for one still stopping, then starts
// PostgreSQL), how long a stop may take before the client ends it (a capture still running ends within 10 s), how
// often the client asks whether the server answers, and how long one question may wait.
export const LIMITS = { start: 60_000, stop: 20_000, poll: 250, probe: 1_500 }
const TAIL = 12 // the server's last lines, for the failure's details
const LOGS_KEPT = 10

export interface ServerSettings {
  python: string | null
  port: number
}

// local/server.toml as setup writes it: top-level `key = "text"` and `key = number` lines. Keys after a table belong to
// it, so reading stops at the first one.
export function readSettings(text: string | null): ServerSettings {
  const settings: ServerSettings = { python: null, port: DEFAULT_PORT }
  for (const line of (text ?? '').split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break
    const found = /^\s*(server_python|server_port)\s*=\s*(?:"([^"\\]*)"|'([^']*)'|(\d+))\s*(?:#.*)?$/.exec(line)
    if (found === null) continue
    if (found[1] === 'server_python') settings.python = found[2] ?? found[3] ?? null
    else if (found[4] !== undefined && Number(found[4]) > 0 && Number(found[4]) < 65536) settings.port = Number(found[4])
  }
  return settings
}

// The folders `conda activate` puts first on PATH, so the environment's own libraries load. Windows names the variable
// in any case, and a second PATH beside a `Path` would leave the choice between them to chance.
export function environmentFor(python: string, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const prefix = dirname(python)
  const folders = [prefix, join(prefix, 'Library', 'mingw-w64', 'bin'), join(prefix, 'Library', 'usr', 'bin'),
    join(prefix, 'Library', 'bin'), join(prefix, 'Scripts'), join(prefix, 'bin')]
  const env: NodeJS.ProcessEnv = {}
  let path = ''
  for (const [key, value] of Object.entries(base)) {
    if (key.toUpperCase() === 'PATH') path = value ?? ''
    else env[key] = value
  }
  env.PATH = [...folders, path].filter((part) => part !== '').join(delimiter)
  env.PYTHONUNBUFFERED = '1' // its lines reach the log as they are written
  env.PYTHONIOENCODING = 'utf-8'
  return env
}

// Who answers at `base`: this system's server, nobody (the port is free), another program, or nothing in time.
export type Probe = 'ours' | 'none' | 'other' | 'silent'

export async function probe(base: string, request: typeof fetch = fetch, limit = LIMITS.probe): Promise<Probe> {
  try {
    const answer = await request(`${base}/api/health`, { signal: AbortSignal.timeout(limit) })
    const body = (await answer.json().catch(() => null)) as { status?: unknown } | null
    return answer.ok && body?.status === 'ok' ? 'ours' : 'other'
  } catch (error) {
    if ((error as { cause?: { code?: unknown } }).cause?.code === 'ECONNREFUSED') return 'none'
    return (error as { name?: unknown }).name === 'TimeoutError' ? 'silent' : 'other'
  }
}

export interface Log {
  path: string
  write(chunk: Buffer): void
  end(): void
}

// A new file for the server's output in local/logs/; the oldest go once there are more than ten.
export function openLog(root: string, now = new Date()): Log {
  const folder = join(root, 'local', 'logs')
  mkdirSync(folder, { recursive: true })
  const named = /^server-\d{8}-\d{6}\.log$/
  const old = readdirSync(folder).filter((name) => named.test(name)).sort()
  for (const name of old.slice(0, Math.max(0, old.length - (LOGS_KEPT - 1)))) rmSync(join(folder, name), { force: true })
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const path = join(folder, `server-${stamp}.log`)
  writeFileSync(path, '', { flag: 'a' }) // there at once: the failure's details name it
  const stream = createWriteStream(path, { flags: 'a' })
  let open = true
  stream.on('error', () => {
    open = false // a log that cannot be written never stops the server
  })
  return {
    path,
    write: (chunk) => {
      if (open) stream.write(chunk)
    },
    end: () => {
      if (open) stream.end()
      open = false
    },
  }
}

function forceStop(pid: number): Promise<void> {
  return new Promise((resolve) => {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve())
  })
}

function stopDatabase(python: string, root: string): Promise<void> {
  return new Promise((resolve) => {
    execFile(python, ['-m', 'mbs', 'db', 'stop'],
      { cwd: join(root, 'server'), env: environmentFor(python, process.env), windowsHide: true, timeout: 90_000 },
      () => resolve())
  })
}

function exitOf(child: ChildProcess, limit: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      resolve(true)
    }
    const timer = setTimeout(() => {
      child.removeListener('exit', done)
      resolve(false)
    }, limit)
    child.once('exit', done)
  })
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface LauncherOptions {
  root: string // the repository: server/ and local/ are in it
  external?: string | undefined // MBS_SERVER_URL: a server this client never starts
  spawn?: (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess
  probe?: (base: string) => Promise<Probe>
  forceStop?: (pid: number) => Promise<void>
  stopDatabase?: (python: string, root: string) => Promise<void>
  openLog?: (root: string) => Log
  limits?: Partial<typeof LIMITS>
}

export class Launcher {
  readonly url: string
  private settings: ServerSettings
  private current: ServerState
  private child: ChildProcess | null = null
  private run: Promise<void> | null = null
  private stopping = false
  private lines: string[] = []
  private partial = ''
  private log = ''
  private readonly limits: typeof LIMITS
  private readonly listeners = new Set<(state: ServerState) => void>()

  constructor(private readonly options: LauncherOptions) {
    this.limits = { ...LIMITS, ...options.limits }
    this.settings = this.read()
    this.url = options.external ?? `http://127.0.0.1:${this.settings.port}`
    this.current = options.external === undefined ? { phase: 'starting', managed: true } : { phase: 'ready', managed: false }
  }

  get state(): ServerState {
    return this.current
  }

  // Whether a server this client started runs now: the client stops it before it ends.
  get owned(): boolean {
    return this.child !== null
  }

  onChange(listener: (state: ServerState) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  // Starts the server unless it is starting or answering already. A failure becomes the state, and is never thrown.
  start(): Promise<void> {
    if (!this.current.managed) return Promise.resolve()
    if (this.run === null && this.current.phase !== 'ready') {
      this.run = this.launch().finally(() => {
        this.run = null
      })
    }
    return this.run ?? Promise.resolve()
  }

  // Stops the server this client started, if one runs: its input closes and it stops on its own; one that does not stop
  // in time is ended with its children, and PostgreSQL after it. Settles once it has stopped.
  async stop(): Promise<void> {
    const child = this.child
    if (child === null) return
    this.stopping = true
    try {
      child.stdin?.end()
      if (await exitOf(child, this.limits.stop)) return
      if (child.pid !== undefined) await (this.options.forceStop ?? forceStop)(child.pid)
      await exitOf(child, 5_000)
      if (this.settings.python !== null) await (this.options.stopDatabase ?? stopDatabase)(this.settings.python, this.options.root)
    } finally {
      if (this.child === child) this.child = null
      this.stopping = false
    }
  }

  private read(): ServerSettings {
    try {
      return readSettings(readFileSync(join(this.options.root, 'local', 'server.toml'), 'utf8'))
    } catch {
      return readSettings(null)
    }
  }

  private async launch(): Promise<void> {
    this.set({ phase: 'starting', managed: true })
    this.lines = []
    this.log = ''
    this.settings = this.read() // setup may have run since the client opened
    // The port is asked first: a server started by hand needs no python named here (H67, 2026-12-05).
    const ask = this.options.probe ?? ((base: string) => probe(base))
    const first = await ask(this.url)
    if (first === 'ours') return this.set({ phase: 'ready', managed: true }) // started by hand: used, and left running
    if (first === 'other') return this.fail('port_taken')
    const python = this.settings.python
    if (python === null || !existsSync(python)) return this.fail('not_set_up')
    const child = this.spawnServer(python)
    const since = Date.now()
    while (Date.now() - since < this.limits.start) {
      await wait(this.limits.poll)
      if (this.child !== child) return // it ended, and ended() said so
      if ((await ask(this.url)) === 'ours') {
        if (this.child === child) this.set({ phase: 'ready', managed: true })
        return
      }
    }
    await this.stop()
    this.fail('timeout')
  }

  private spawnServer(python: string): ChildProcess {
    const log = (this.options.openLog ?? openLog)(this.options.root)
    this.log = log.path
    this.partial = ''
    const child = (this.options.spawn ?? spawn)(python, ['-m', 'mbs', 'serve', '--stop-when-stdin-closes'], {
      cwd: join(this.options.root, 'server'),
      env: environmentFor(python, process.env),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child
    const keep = (chunk: Buffer) => {
      log.write(chunk)
      this.remember(chunk.toString('utf8'))
    }
    child.stdout?.on('data', keep)
    child.stderr?.on('data', keep)
    child.stdin?.on('error', () => undefined) // a server that has ended has closed its end already
    child.once('error', (error) => this.ended(child, `The server could not be started: ${error.message}`))
    child.once('exit', (code) => this.ended(child, code === null ? 'The server was ended.' : `The server ended with exit code ${code}.`))
    child.once('close', () => log.end())
    return child
  }

  private remember(text: string): void {
    const lines = (this.partial + text).split(/\r?\n/)
    this.partial = lines.pop() ?? ''
    this.lines.push(...lines.filter((line) => line.trim() !== ''))
    if (this.lines.length > TAIL) this.lines.splice(0, this.lines.length - TAIL)
  }

  private ended(child: ChildProcess, why: string): void {
    if (this.child !== child) return
    this.child = null
    if (this.stopping) return
    if (this.partial.trim() !== '') this.lines.push(this.partial)
    this.partial = ''
    this.lines = [...this.lines, why].slice(-TAIL)
    this.fail(this.current.phase === 'ready' ? 'stopped' : 'exited')
  }

  private fail(failure: ServerFailure): void {
    this.set({
      phase: 'failed',
      managed: true,
      failure,
      port: this.settings.port,
      ...(this.lines.length > 0 ? { lines: [...this.lines] } : {}),
      ...(this.log !== '' ? { log: this.log } : {}),
    })
  }

  private set(state: ServerState): void {
    this.current = state
    for (const listener of this.listeners) listener(state)
  }
}

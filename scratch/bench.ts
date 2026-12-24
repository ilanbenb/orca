/* oxlint-disable -- throwaway measuring scripts on a branch that is never merged */
import { DaemonClient } from '../src/main/daemon/transport/client/daemon-client'
import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import { randomUUID as ru } from 'node:crypto'
const [, , N, out, ROOT] = process.argv as string[],
  QUICK = process.env.QUICK === '1'
const CONFIGS: Record<string, Record<string, string>> = JSON.parse(
  fs.readFileSync(ROOT + '\\configs.json', 'utf8')
)
const APP = ROOT + '\\app',
  R = APP + '\\resources',
  G = ROOT + '\\gen',
  EN = R + '\\app.asar.unpacked\\out\\main\\daemon-entry.js',
  NODE = process.execPath
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  q = (a: number[], p: number) =>
    [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]
const ps = (s: string) =>
  new Promise<any>((r) =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', s],
      { windowsHide: true, maxBuffer: 1e7 },
      (_e, o) => {
        try {
          r(JSON.parse(o))
        } catch {
          r({ err: o })
        }
      }
    )
  )
const mem = (p: number) =>
  ps(
    `$p=Get-Process -Id ${p};$c=Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter 'IDProcess=${p}';@{commit=$p.PrivateMemorySize64/1MB;pws=$c.WorkingSetPrivate/1MB;ws=$p.WorkingSet64/1MB;cpu=$p.TotalProcessorTime.TotalMilliseconds;win=[int]$p.MainWindowHandle}|ConvertTo-Json -Compress`
  )
const load = async () =>
  await ps(
    `@{l=(Get-CimInstance Win32_Processor).LoadPercentage;free=(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB}|ConvertTo-Json -Compress`
  )
const KINDS = ['plain', 'colour', 'redraw', 'unicode'],
  ARMS = (process.env.ARMS || 'node,jit').split(',')
for (let i = 0; i < +N; i++)
  for (const arm of i % 2 ? [...ARMS].reverse() : ARMS) {
    const d = `${ROOT}\\h\\${arm}${i}-${ru().slice(0, 6)}`
    fs.mkdirSync(d + '\\daemon', { recursive: true })
    const S = `\\\\?\\pipe\\orca-bunjit-bench-${ru()}`,
      T = d + '\\daemon\\d.token'
    const args = [
      '--socket',
      S,
      '--token',
      T,
      '--pid-record',
      d + '\\daemon\\d.pid',
      '--launch-nonce',
      ru(),
      '--entry-path',
      EN,
      '--app-version',
      '1.4.323',
      '--spawner-exec-path',
      APP + '\\Orca.exe'
    ]
    const env: any = {
      ORCA_USER_DATA_PATH: d,
      USERPROFILE: d,
      APPDATA: d,
      LOCALAPPDATA: d,
      TEMP: d,
      TMP: d,
      ELECTRON_RUN_AS_NODE: '1',
      ORCA_TELEMETRY_DISABLED: '1',
      DO_NOT_TRACK: '1'
    }
    for (const k of [
      'SystemRoot',
      'SystemDrive',
      'windir',
      'ComSpec',
      'PATH',
      'PATHEXT',
      'NUMBER_OF_PROCESSORS',
      'PROCESSOR_ARCHITECTURE',
      'USERNAME',
      'ProgramFiles',
      'ProgramData'
    ])
      if (process.env[k]) env[k] = process.env[k]
    if (arm !== 'node')
      Object.assign(
        env,
        {
          BUN_OPTIONS: '--smol',
          BUN_JSC_forceRAMSize: String(256 * 1024 * 1024),
          ORCA_APP_RESOURCES_PATH: R,
          ORCA_TERMINAL_HOST_BIN: R + '\\bin\\orca-terminal-host.exe'
        },
        CONFIGS[arm]
      )
    const rec: any = { i, arm, load: await load(), cells: {} },
      t0 = performance.now()
    const c = spawn(
      arm === 'node'
        ? APP + '\\Orca.exe'
        : CONFIGS[arm].X_EXE
          ? process.env.JIT!.replace('.exe', '-pe.exe')
          : process.env.JIT!,
      arm === 'node'
        ? ['--max-semi-space-size=4', EN, ...args]
        : ['--orca-internal-child', 'daemon-entry', ...args],
      { cwd: d, env, detached: true, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
    )
    let err = ''
    c.stderr!.on('data', (b) => (err += b))
    let host = 0,
      cl: any
    try {
      await new Promise<void>((r, j) => {
        c.on('message', (m: any) => m.type === 'ready' && r())
        c.on('exit', (x) => j(new Error('exit ' + x + err)))
        setTimeout(() => j(new Error('not ready ' + err)), 60000)
      })
      rec.ready = performance.now() - t0
      cl = new DaemonClient({ socketPath: S, tokenPath: T } as any)
      await cl.ensureConnected()
      const on: Record<string, (x: string) => void> = {}
      cl.onEvent((e: any) => {
        if (e.event === 'data')
          on[e.sessionId ?? e.payload?.sessionId]?.(String(e.payload?.data ?? ''))
      })
      const w = (id: string, data: string) => cl.notify('write', { sessionId: id, data })
      const until = (id: string, m: string, ms = 90000) => {
        let tail = ''
        return Promise.race([
          new Promise<boolean>(
            (r) =>
              (on[id] = (x) => {
                const y = tail + x
                tail = y.slice(-64)
                if (y.includes(m)) r(true)
              })
          ),
          sleep(ms).then(() => false)
        ])
      }
      const open = async (mode: string) => {
        const id = ru()
        const t = performance.now()
        on[id] = () => {}
        const first = new Promise<void>((r) => (on[id] = () => r()))
        await cl.request('createOrAttach', {
          sessionId: id,
          cols: 120,
          rows: 30,
          cwd: d,
          shellOverride: 'cmd.exe'
        })
        await Promise.race([first, sleep(15000)])
        const ms = performance.now() - t
        await sleep(800)
        const p = until(id, 'ZreadyQ', 20000)
        w(id, `"${NODE}" "${ROOT}\\emit.cjs" ${mode}\r`)
        if (!(await p)) throw new Error('emitter did not start ' + mode)
        return [id, ms] as [string, number]
      }
      await sleep(2000)
      rec.mem0 = await mem(c.pid!)
      const [A, ms] = await open(G)
      rec.firstTerm = ms
      const [B] = await open('echo')
      try {
        host = JSON.parse(fs.readFileSync(d + '\\daemon\\pty-host-v2.pid', 'utf8')).pid
      } catch {}
      await sleep(500)
      rec.memT = await mem(c.pid!)
      const map = async (when: string) => {
        if (process.env.MAP === '1')
          console.log(
            `### ${arm} ${when}\n` +
              (await new Promise<string>((r) =>
                execFile(
                  'powershell.exe',
                  [
                    '-NoProfile',
                    '-ExecutionPolicy',
                    'Bypass',
                    '-File',
                    ROOT + '\\vmmap.ps1',
                    String(c.pid)
                  ],
                  { windowsHide: true, maxBuffer: 1e7 },
                  (_e, o, e2) => r(o + e2)
                )
              ))
          )
      }
      await map('two terminals')
      const run = async (name: string, mark: string) => {
        const p = until(A, 'Z' + mark + 'Q'),
          t = performance.now()
        w(A, `${mark} ${name}\r`)
        return (await p) ? performance.now() - t : null
      }
      for (const k of KINDS) await run(k + '-1m', 'warm' + k)
      if (QUICK) {
        for (const k of KINDS) rec.cells[k + '-8m'] = [await run(k + '-8m', 'q' + k), 0, 0]
        rec.mem1 = await mem(c.pid!)
        await map('after output')
        await sleep(14000)
        rec.mem20 = await mem(c.pid!)
        await map('14 s later')
      } else {
        const cells = KINDS.flatMap((k) => ['8m', '23m'].map((s) => k + '-' + s))
        if (i % 2) cells.reverse()
        for (const n of cells) {
          const m0 = await mem(c.pid!)
          const t = await run(n, 'c' + n.replace('-', ''))
          const m1 = await mem(c.pid!)
          rec.cells[n] = [t, m1.cpu - m0.cpu, m1.commit]
        }
        const echo = async (n: number, stop?: () => boolean) => {
          const lat: number[] = []
          for (let j = 0; j < n && !stop?.(); j++) {
            const t = performance.now()
            const p = new Promise<number>((r) => (on[B] = () => r(performance.now() - t)))
            w(B, 'x')
            lat.push(await Promise.race([p, sleep(5000).then(() => 5000)]))
            await sleep(15)
          }
          return lat
        }
        const idle = await echo(100)
        rec.typeIdle = [q(idle, 0.5), q(idle, 0.95)]
        let done = false
        const fl = run('6*plain-23m 6*colour-23m', 'flood').then(() => (done = true))
        await sleep(300)
        const busy = await echo(600, () => done)
        await fl
        rec.typeFlood = [q(busy, 0.5), q(busy, 0.95), Math.max(...busy), busy.length]
        rec.ctrlc = []
        for (let k = 0; k < 10; k++) {
          let last = 0
          on[A] = () => (last = performance.now())
          w(A, `cc${k} 40*plain-23m 40*colour-23m\r`)
          await sleep(500 + 13 * k)
          const t = performance.now()
          w(A, '\x03')
          await sleep(400)
          while (performance.now() - last < 400) await sleep(20)
          rec.ctrlc.push(Math.max(0, last - t))
        }
        rec.mem1 = await mem(c.pid!)
        await sleep(20000)
        rec.mem20 = await mem(c.pid!)
        const ids: string[] = []
        for (let k = 0; k < 23; k++) ids.push((await open(G))[0])
        for (const id of ids) {
          const p = until(id, 'ZfillQ')
          w(id, 'fill colour-1m\r')
          if (!(await p)) throw new Error('fill')
        }
        await sleep(25000)
        rec.memFull = await mem(c.pid!)
        await map('25 full terminals')
      }
    } catch (e: any) {
      rec.error = String(e?.stack ?? e).slice(0, 600) + ' | ' + err.slice(0, 600)
    }
    fs.appendFileSync(out, JSON.stringify(rec) + '\n')
    c.removeAllListeners('exit')
    try {
      cl?.disconnect()
    } catch {}
    for (const p of [c.pid, host])
      if (p)
        try {
          process.kill(p, 'SIGKILL')
        } catch {}
    await sleep(1500)
    try {
      fs.rmSync(d, { recursive: true, force: true })
    } catch {}
  }
console.log('BENCH-DONE')
process.exit(0)

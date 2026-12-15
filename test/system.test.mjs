import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSystem } from '../src/system.mjs'
import { parseDetail } from '../src/processes.mjs'

test('CPU uses delta busy time, excludes guest and iowait; RAM uses MemAvailable', () => {
  const s = parseSystem('cpu 10 0 0 50 0 0 0 0 4 0\ncpu 20 0 0 58 2 0 0 0 9 0\ncores 8\nMemTotal: 8192\nMemAvailable: 4096')
  assert.deepEqual(s, { cpu: 50, cores: 8, totalKiB: 8192, usedKiB: 4096, memory: 50 })
  assert.throws(() => parseSystem('invalid'))
})

test('joins named clocks, process resources, optional pmon rates and NVLink by device', () => {
  const data = parseDetail(`GPU 00000000:AA:00.0
    Clocks
        Graphics                          : 1800 MHz
    Processes
        Process ID                        : 42
            Name                          : /bin/train
            Used GPU Memory               : 40 MiB
--- GPU FLEET OWNERS ---
42 user1 106.5 1024 /bin/train --epoch 2
--- GPU FLEET CPU ---
100
20.02
42 400 250
--- GPU FLEET PMON ---
# gpu pid type sm mem enc dec command
2 42 C 90 5 - 0 train
--- GPU FLEET NVLINK ---
GPU 2: Model
    Link 0: 25 GB/s
`)
  const bus = '00000000:AA:00.0'
  assert.equal(data.hardware[bus].fields['Clocks/Graphics'], '1800 MHz')
  assert.equal(data.processes[bus][0].command, '/bin/train --epoch 2')
  assert.equal(data.processes[bus][0].rss, 1024)
  assert.equal(data.cpu.pids['42'].ticks, 250)
  assert.deepEqual(data.rates['2:42'], { sm: 90, mem: 5, enc: null, dec: 0 })
  assert.match(data.nvlink[2], /25 GB\/s/)
})

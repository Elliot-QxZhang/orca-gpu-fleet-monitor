import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseProcesses } from '../src/processes.mjs'
import { parseGpus } from '../src/collector.mjs'

test('按 PCI 地址关联显卡，跨卡 PID、图形进程及不可见用户名独立处理', () => {
  const gpus = parseGpus('0, GPU A, 0, 1024, 0, 60, 52, 00000000:01:00.0\n1, GPU B, 320, 2048, 30, 40, 62, 00000000:ab:00.0', true)
  const sample = parseProcesses(`GPU 00000000:AB:00.0
    Processes
        Process ID : 42
            Type : G
            Name : /usr/bin/Xorg
            Used GPU Memory : 20 MiB
        Process ID : 99
            Type : C
            Name : /usr/bin/python3
            Used GPU Memory : 300 MiB
GPU 00000000:01:00.0
    Processes
        Process ID : 99
            Type : C
            Name : /usr/bin/python3
            Used GPU Memory : N/A

--- GPU FLEET OWNERS ---
99 researcher
`)
  const rows = sample[gpus[1].bus]
  assert.deepEqual(rows.map(p => [p.pid, p.user, p.type, p.used]), [[99, 'researcher', 'C', 300], [42, null, 'G', 20]])
  assert.equal(rows[0].name, '/usr/bin/python3')
  assert.deepEqual(sample[gpus[0].bus][0], { ...rows[0], used: null })
})

test('区分空列表、驱动不可用和快照不完整', () => {
  const snapshot = 'GPU 00000000:01:00.0\n    Processes : None\nGPU 00000000:02:00.0\n    Processes : N/A'
  assert.deepEqual(parseProcesses(snapshot + '\n--- GPU FLEET OWNERS ---\n'), {
    '00000000:01:00.0': [], '00000000:02:00.0': null
  })
  assert.throws(() => parseProcesses(snapshot))
})

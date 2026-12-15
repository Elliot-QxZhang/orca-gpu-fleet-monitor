import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readConfig, defaults } from '../src/config.mjs'
import { parseGpus, parseUsage, sample } from '../src/collector.mjs'
import { startPolling } from '../panel/poller.mjs'
import { gib, memoryLevel } from '../panel/card.mjs'

test('显存按 MiB 转 GiB，区分边界和缺失指标', () => {
  const [first, second] = parseGpus('1, NVIDIA H100, N/A, 81920, N/A, [Not Supported], N/A\r\n0, "GPU, PCIe", 22630, 24576, 98, 65, 174.25\n')
  assert.deepEqual(first, { index: 0, name: 'GPU, PCIe', used: 22630, total: 24576, utilization: 98, temperature: 65, power: 174.25 })
  assert.deepEqual([gib(first.used), gib(first.total), gib(second.used)], ['22.1', '24.0', '—'])
  assert.equal(second.utilization, null)
  assert.deepEqual([0, 49.99, 50, 80, 80.01, 100].map(memoryLevel), ['low', 'low', 'mid', 'mid', 'high', 'high'])
  assert.throws(() => parseGpus('0, H100, unknown, 80000, 0, 60, 2'))
  assert.deepEqual(parseGpus('No devices were found'), [])
})

test('空列表、顺序及无效配置', async () => {
  assert.deepEqual(readConfig({ servers: [] }).servers, [])
  assert.deepEqual(readConfig({ servers: ['b', 'a'] }).servers, ['b', 'a'])
  for (const servers of [['a', 'a'], ['-V'], ['a b'], ['host\ncommand']]) {
    assert.throws(() => readConfig({ servers }))
  }
  assert.throws(() => readConfig({ sshTimeout: 0 }))
  assert.throws(() => readConfig({ refreshInterval: 1.5 }))
  await assert.rejects(sample('-invalid', 10))
})

test('八机各八卡，慢主机不阻塞，其余主机可独立更新；关闭丢弃过期结果', async () => {
  const servers = Array.from({ length: 8 }, (_, n) => 'server-' + n)
  const csv = Array.from({ length: 8 }, (_, n) => [n, 'RTX A6000', 512 * n, 49140, n * 10, 45, 60].join(',')).join('\n')
  const pending = new Map()
  const results = new Map()
  const poller = startPolling({ ...defaults, servers }, (host, _timeout, signal) =>
    new Promise(resolve => pending.set(host, { resolve, signal })), (host, result) => results.set(host, result))
  try {
    const frame = { status: 'online', gpus: parseGpus(csv) }
    assert.equal(pending.size, 8)
    const slow = pending.get(servers[7])
    for (const host of servers.slice(0, 7)) pending.get(host).resolve(frame)
    await Promise.resolve()
    assert.equal(results.size, 7)
    poller.refresh()
    assert.equal(pending.get(servers[7]), slow)
    slow.resolve(frame)
    await Promise.resolve()
    assert.equal([...results.values()].flatMap(result => result.gpus).length, 64)
    const last = pending.get(servers[0])
    poller.stop()
    assert.equal(last.signal.aborted, true)
    last.resolve({ status: 'offline' })
    await Promise.resolve()
    assert.equal(results.get(servers[0]), frame)
  } finally {
    poller.stop()
  }
})

test('超时主机自动重试，健康主机维持刷新间隔', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const online = []
  const retry = []
  const poller = startPolling({ ...defaults, servers: ['a', 'b'], refreshInterval: 1 },
    async host => ({ status: host === 'a' || retry.length === 2 ? 'online' : 'offline' }),
    (host, result) => (host === 'a' ? online : retry).push(result.status))
  try {
    await Promise.resolve()
    for (let i = 0; i < 3; i++) {
      t.mock.timers.tick(1000)
      await Promise.resolve()
    }
    assert.deepEqual(retry, ['offline', 'offline', 'online'])
    assert.equal(online.length, 4)
  } finally {
    poller.stop()
  }
})

test('总览按实际卡号排序，区分未知读数与零占用', () => {
  assert.deepEqual(parseUsage('8, 100\n2, [N/A]\n0, 0\n'), [
    { index: 0, utilization: 0 }, { index: 2, utilization: null }, { index: 8, utilization: 100 }
  ])
  assert.deepEqual(parseUsage('No devices were found'), [])
  assert.throws(() => parseUsage('0, 101'))
})

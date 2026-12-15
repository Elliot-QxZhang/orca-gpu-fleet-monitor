import { execFile } from 'node:child_process'
import { processQuery, parseProcesses, detailQuery, parseDetail } from './processes.mjs'
import { promisify } from 'node:util'
import { homedir } from 'node:os'
import { validAlias, boundedSeconds } from './config.mjs'

import { systemQuery, parseSystem } from './system.mjs'

const run = promisify(execFile)
export const query = 'LC_ALL=C nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw,pci.bus_id --format=csv,noheader,nounits'

function metric(text, max = Infinity) {
  if (/^(?:N\/A|\[?Not Supported\]?|\[N\/A\]|\[Unknown Error\])$/i.test(text)) return null
  if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text)) || Number(text) > max) {
    throw Error('nvidia-smi 返回了无法识别的指标值。')
  }
  return Number(text)
}

const usageQuery = 'LC_ALL=C nvidia-smi --query-gpu=index,utilization.gpu --format=csv,noheader,nounits'

export function parseUsage(csv) {
  const gpus = new Map()
  for (const line of csv.trim().split(/\r?\n/)) {
    if (!line.trim() || line.trim() === 'No devices were found') continue
    const match = /^\s*(\d+)\s*,\s*([^,]+?)\s*$/.exec(line)
    if (!match || gpus.has(Number(match[1]))) throw Error('GPU 利用率输出格式异常。')
    const index = Number(match[1])
    gpus.set(index, { index, utilization: metric(match[2], 100) })
  }
  return Array.from(gpus.values()).sort((a, b) => a.index - b.index)
}

export function parseGpus(csv, withBus = false) {
  const rows = []
  const indices = new Set()
  for (const line of csv.trim().split(/\r?\n/)) {
    if (!line.trim() || line.trim() === 'No devices were found') continue
    // The five metrics and index are numeric. The model in between may contain commas.
    const fields = line.split(',').map(value => value.trim())
    const bus = withBus ? fields.pop()?.toUpperCase() : null
    if (fields.length < 7) throw Error('nvidia-smi 输出格式异常。')
    const [used, total, utilization, temperature, power] = fields.splice(-5)
    const index = fields.shift()
    const name = fields.join(', ').replace(/^"(.*)"$/, '$1').replace(/""/g, '"')
    if (!/^\d+$/.test(index) || !name || indices.has(Number(index))) throw Error('GPU 编号或型号无效。')
    indices.add(Number(index))
    rows.push({
      ...(bus ? { bus } : {}), index: Number(index), name, used: metric(used), total: metric(total),
      utilization: metric(utilization, 100), temperature: metric(temperature), power: metric(power)
    })
  }
  return rows.sort((a, b) => a.index - b.index)
}

function validateTarget(host, timeout) {
  if (!validAlias(host) || !boundedSeconds(timeout, 90)) throw Error('SSH 参数无效。')
}

async function ssh(host, timeout, signal, command) {
  const args = ['-nT', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oClearAllForwardings=yes',
    '-oForwardAgent=no', '-oConnectionAttempts=1', '-oConnectTimeout=' + timeout]
  // Leave room for the expanded 40-character %C in a Unix-domain socket path.
  if (process.platform !== 'win32' && Buffer.byteLength(homedir()) + 56 < 104) {
    args.push('-oControlMaster=auto', '-oControlPersist=60', '-oControlPath=~/.ssh/gpu-fleet-%C')
  }
  const { stdout } = await run('ssh', [...args, '--', host, command], {
    signal, timeout: timeout * 1000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024, windowsHide: true
  })
  return stdout
}

export async function sampleProcesses(host, timeout, signal) {
  validateTarget(host, timeout)
  return parseProcesses(await ssh(host, timeout, signal, processQuery))
}

export async function sampleDetail(host, timeout, signal) {
  validateTarget(host, timeout)
  return parseDetail(await ssh(host, timeout, signal, detailQuery))
}

export function sampleUsage(host, timeout, signal) {
  return collect(host, timeout, signal, usageQuery, text => ({ gpus: parseUsage(text) }))
}

export function sampleSystem(host, timeout, signal) {
  return collect(host, timeout, signal, systemQuery, text => ({ system: parseSystem(text) }))
}

export function sample(host, timeout, signal) {
  return collect(host, timeout, signal, query, text => ({ gpus: parseGpus(text, true) }))
}

async function collect(host, timeout, signal, command, decode) {
  validateTarget(host, timeout)
  try {
    const stdout = await ssh(host, timeout, signal, command)
    return { status: 'online', ...decode(stdout), at: Date.now() }
  } catch (error) {
    if (signal?.aborted) throw error
    if ((command === query || command === usageQuery) && /^No devices were found\s*$/i.test(error.stdout?.trim() || error.stderr?.trim() || '')) {
      return { status: 'online', gpus: [], at: Date.now() }
    }
    const offline = error.killed || error.code === 255
    const diagnostic = error.stderr?.trim() || (error.code === 255 ? 'SSH 连接已断开。' : error.stdout || error.message)
    let message = String(diagnostic).trim().slice(0, 400)
    if (error.killed) message = 'SSH 查询超时（' + timeout + ' 秒）'
    if (error.code === 'ENOENT') message = '本机未找到 OpenSSH 客户端 ssh。'
    return { status: offline ? 'offline' : 'error', message, at: Date.now() }
  }
}

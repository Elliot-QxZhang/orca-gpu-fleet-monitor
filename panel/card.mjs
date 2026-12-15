import { trend } from './trend.mjs'

export function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function gib(mib) {
  return mib === null ? '—' : (mib / 1024).toFixed(1)
}

export function memoryLevel(percent) {
  return percent < 50 ? 'low' : percent <= 80 ? 'mid' : 'high'
}

function gpuMetrics(gpu, config) {
  const row = document.createDocumentFragment()
  const metrics = element('div', 'metrics')
  metrics.append(element('span', 'gpu-id', 'GPU ' + gpu.index))
  const sensors = []
  if (config.showTemperature && gpu.temperature !== null) sensors.push(gpu.temperature + ' °C')
  if (config.showPower && gpu.power !== null) sensors.push(Math.round(gpu.power) + ' W')
  if (sensors.length) metrics.append(element('span', 'sensors', sensors.join(' · ')))
  const usage = gpu.utilization === null ? '—' : gpu.utilization + '%'
  metrics.append(element('span', 'usage', '算力 ' + usage))
  row.append(metrics)
  row.append(element('div', 'model', gpu.name))
  const memory = element('div', 'memory')
  const bar = element('progress')
  bar.max = 100
  const known = gpu.used !== null && gpu.total > 0
  const percent = known ? gpu.used / gpu.total * 100 : 0
  bar.value = Math.min(100, percent)
  bar.className = memoryLevel(percent)
  bar.setAttribute('aria-label', 'GPU ' + gpu.index + ' 显存占用')
  if (!known) bar.style.visibility = 'hidden'
  const amount = gib(gpu.used) + ' / ' + gib(gpu.total) + ' GiB'
  memory.append(bar, element('span', 'amount', amount))
  row.append(memory)
  return row
}

function unit(value, suffix) {
  return Number.isFinite(value) ? value + suffix : '—'
}

function deviceReadings(hardware, nvlink, config) {
  const f = hardware?.fields || {}
  const read = (...paths) => paths.map(p => f[p]).find(v => v && v !== 'N/A') || '—'
  const pairs = [
    ['架构', read('Product Architecture')], ['性能状态', read('Performance State')],
    ['空闲显存', read('FB Memory Usage/Free')], ['显存 I/O', read('Utilization/Memory')]
  ]
  if (config.showTemperature) pairs.push(['核心 / 显存温度', read('Temperature/GPU Current Temp') + ' / ' + read('Temperature/Memory Current Temp')])
  if (config.showPower) pairs.push(['功耗 / 上限', read('GPU Power Readings/Instantaneous Power Draw', 'GPU Power Readings/Power Draw', 'Power Readings/Power Draw') + ' / ' + read('GPU Power Readings/Current Power Limit', 'Power Readings/Power Limit')])
  const grid = element('dl', 'device-stats')
  for (const [label, value] of pairs) grid.append(element('dt', '', label), element('dd', '', value))
  const extra = Object.entries(f)
    .filter(([path, value]) => value !== 'N/A' && !/clocks?|encoder|decoder|fan speed|\bpci(?:e)?\b|^Processes\//i.test(path))
    .map(([path, value]) => path + ' · ' + value)
  if (nvlink) extra.push('NVLink\n' + nvlink)
  const raw = extra.join('\n') || '设备扩展数据不可用'
  return { grid, raw }
}

function createGpuRow(config) {
  const node = element('article', 'gpu')
  const metrics = element('div')
  const charts = element('div', 'gpu-charts')
  const utilization = trend('GPU 算力', 'compute'), memory = trend('显存占用', 'capacity')
  for (const [chart, label] of [[utilization, '算力'], [memory, '显存']]) {
    const group = element('div', 'metric-label', label)
    group.append(chart.canvas)
    charts.append(group)
  }
  const stats = element('div')
  const device = element('details', 'device-report')
  const raw = element('pre')
  device.append(element('summary', '', '更多设备读数'), raw)
  const details = element('details', 'processes')
  details.open = true
  const summary = element('summary')
  const list = element('ul', 'process-list')
  const note = element('div', 'process-note')
  details.append(summary, list)
  node.append(metrics, charts, stats, details, note, device)
  let gpu

  function update(reading) {
    gpu = reading
    metrics.replaceChildren(gpuMetrics(gpu, config))
    utilization.add(gpu.utilization)
    memory.add(gpu.total && gpu.used !== null ? gpu.used / gpu.total * 100 : null)
  }

  function detail(data) {
    const hw = data?.hardware?.[gpu.bus]
    const readings = deviceReadings(hw, data?.nvlink?.[gpu.index], config)
    stats.replaceChildren(readings.grid)
    raw.textContent = readings.raw
    const processes = data?.processes?.[gpu.bus]
    details.hidden = !processes?.length
    note.hidden = !details.hidden
    const opened = new Set(Array.from(list.querySelectorAll('.command[open]'), command => command.dataset.pid))
    list.replaceChildren()
    if (!processes?.length) {
      note.textContent = data === undefined ? '正在读取设备与进程…' : processes ? '无 GPU 进程' : '进程信息不可用'
      return
    }
    const users = [...new Set(processes.map(p => p.user || '未知用户'))].join('、')
    summary.textContent = users + ' · ' + processes.length + ' 个进程'
    for (const p of processes) {
      const item = element('li')
      const name = p.name || '未知进程'
      const title = element('strong', 'process-name', name.split('/').pop() || name)
      title.title = name
      const rate = data.rates?.[gpu.index + ':' + p.pid] || {}
      const type = { C: '计算', G: '图形', 'C+G': '计算和图形' }[p.type] || p.type
      item.append(title, element('span', 'process-info', [p.user || '未知用户', 'PID ' + p.pid, type, '显存 ' + unit(p.used, ' MiB')].filter(Boolean).join(' · ')),
        element('span', 'process-info', 'GPU ' + unit(rate.sm, '%') + ' · ' + (p.currentCpu == null ? '平均 CPU ' + unit(p.cpu, '%') : 'CPU ' + unit(p.currentCpu, '%')) + ' · RAM ' + unit(p.rss == null ? null : Math.round(p.rss / 1024), ' MiB')))
      if (p.command) {
        const command = element('details', 'command')
        command.dataset.pid = String(p.pid)
        command.open = opened.has(String(p.pid))
        command.append(element('summary', '', '命令行'), element('code', '', p.command))
        item.append(command)
      }
      list.append(item)
    }
  }
  return { node, update, detail }
}

export function createGpuPage(config) {
  const node = element('section', 'gpu-page')
  const rows = new Map()
  let snapshot
  function updateDetail(data) {
    const previous = snapshot?.cpu
    const current = data?.cpu
    if (previous && current?.hz > 0 && current.uptime > previous.uptime && previous.hz === current.hz) {
      for (const processes of Object.values(data.processes)) {
        for (const p of processes || []) {
          const now = current.pids[p.pid], before = previous.pids[p.pid]
          if (now && before?.start === now.start && now.ticks >= before.ticks) {
            p.currentCpu = Math.round(100 * (now.ticks - before.ticks) / current.hz / (current.uptime - previous.uptime))
          }
        }
      }
    }
    snapshot = data
    for (const row of rows.values()) row.detail(data)
  }
  function update(result) {
    const gpus = result.gpus || []
    if (!gpus.length) {
      rows.clear()
      snapshot = undefined
      const message = result.message || (result.status === 'online' ? '未检测到 NVIDIA GPU' : '正在读取 GPU…')
      node.replaceChildren(element('p', 'note', message))
      return
    }
    if (!rows.size) node.replaceChildren()
    const present = new Set()
    for (const [i, gpu] of gpus.entries()) {
      const key = gpu.bus || String(gpu.index)
      present.add(key)
      const fresh = !rows.has(key)
      if (fresh) rows.set(key, createGpuRow(config))
      const row = rows.get(key)
      if (node.children[i] !== row.node) node.insertBefore(row.node, node.children[i] || null)
      row.update(gpu)
      if (fresh) row.detail(snapshot)
    }
    for (const [key, row] of rows) {
      if (!present.has(key)) { row.node.remove(); rows.delete(key) }
    }
  }
  update({ status: 'loading' })
  return { node, update, updateDetail }
}

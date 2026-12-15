// One timer and at most one outstanding panel request per server.
export function startPolling(config, request, onResult) {
  const tasks = new Map(config.servers.map(host => [host, { timer: null, controller: null, failures: 0 }]))
  let stopped = false

  async function poll(host, task) {
    if (stopped || task.controller) return
    clearTimeout(task.timer)
    task.controller = new AbortController()
    const started = performance.now()
    let result
    try {
      result = await request(host, config.sshTimeout, task.controller.signal)
    } catch (error) {
      result = { status: 'error', message: error.message || String(error), at: Date.now() }
    }
    task.controller = null
    if (stopped) return
    onResult(host, result)
    const interval = config.refreshInterval * 1000
    task.failures = result.status === 'online' ? 0 : Math.min(task.failures + 1, 6)
    const delay = task.failures
      ? Math.max(interval, Math.min(60000, interval * 2 ** (task.failures - 1)))
      : Math.max(0, interval - (performance.now() - started))
    task.timer = setTimeout(() => poll(host, task), delay)
  }

  function refresh() {
    for (const [host, task] of tasks) void poll(host, task)
  }
  refresh()
  return {
    refresh,
    stop() {
      stopped = true
      for (const task of tasks.values()) {
        clearTimeout(task.timer)
        task.controller?.abort()
      }
    }
  }
}

// A literal SSH Host alias, passed as a separate argv element to OpenSSH.
export function validAlias(host) {
  return typeof host === 'string' && host.length <= 253 &&
    /^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(host)
}

export const defaults = {
  servers: ['191', '192', '193', '194', '196', '197', '200'], refreshInterval: 5, sshTimeout: 15,
  showTemperature: true, showPower: true, compactMode: true
}

export function boundedSeconds(n, max) {
  return Number.isInteger(n) && n >= 1 && n <= max
}

export function readConfig(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('配置应为 JSON 对象。')
  const config = { ...defaults, ...value }
  if (!Array.isArray(config.servers) || !config.servers.every(validAlias)) {
    throw Error('请填写有效的 SSH Host 别名，可使用字母、数字、点、下划线及连字符。')
  }
  if (new Set(config.servers).size !== config.servers.length) throw Error('服务器列表有重复别名。')
  if (!boundedSeconds(config.refreshInterval, 3600)) throw Error('刷新间隔应为 1 到 3600 秒的整数。')
  if (!boundedSeconds(config.sshTimeout, 90)) throw Error('SSH 超时应为 1 到 90 秒的整数。')
  for (const key of ['showTemperature', 'showPower', 'compactMode']) {
    if (typeof config[key] !== 'boolean') throw Error(key + ' 应为布尔值。')
  }
  return config
}

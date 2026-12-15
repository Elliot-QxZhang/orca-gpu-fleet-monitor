// Each graph keeps a bounded series. A missing sample breaks the line.
export function trend(label, tone) {
  const canvas = document.createElement('canvas')
  canvas.className = 'trend ' + tone
  canvas.width = 320
  canvas.height = 52
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label + '，最近 60 次采样，纵轴 0–100%')
  canvas.title = canvas.getAttribute('aria-label')
  const values = []
  function add(value) {
    values.push(value)
    if (values.length > 60) values.shift()
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, 320, 52)
    ctx.strokeStyle = ctx.fillStyle = getComputedStyle(canvas).color
    ctx.lineWidth = 2.5
    ctx.beginPath()
    let connected = false
    values.forEach((v, i) => {
      if (!Number.isFinite(v)) { connected = false; return }
      const x = values.length === 1 ? 318 : 2 + i * 316 / (values.length - 1)
      const y = 49 - Math.max(0, Math.min(100, v)) * .46
      if (connected) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
      connected = true
    })
    ctx.stroke()
  }
  return { canvas, add }
}

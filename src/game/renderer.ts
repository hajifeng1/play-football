import { FIELD, getDefinition } from './data'
import { GameLoop } from './engine'
import type { Match } from './match'
import type { Player } from './types'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const WORLD_RESOLUTION = 120
const WORLD_MARGIN_X = .8
const WORLD_MARGIN_Y = .65
interface Particle { active: boolean; x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }

export class PitchRenderer {
  private ctx: CanvasRenderingContext2D
  private loop: GameLoop
  private width = 1000
  private height = 600
  private dpr = 1
  private time = 0
  private lastLog = 0
  private shake = 0
  private trailClock = 0
  private trailIndex = 0
  private trail: { x: number; y: number; active: boolean }[] = Array.from({ length: 16 }, () => ({ x: 5, y: 3, active: false }))
  private particles: Particle[] = Array.from({ length: 100 }, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, color: '#d7ff55', size: 3 }))
  private smooth = new Map<string, { x: number; y: number }>()
  private resizeObserver: ResizeObserver | null = null
  private worldCache = document.createElement('canvas')
  private camera = { x: FIELD.width / 2, y: FIELD.height / 2, worldWidth: 11.5 }
  private renderMs = 0

  constructor(private canvas: HTMLCanvasElement, private match: Match) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas2D is unavailable')
    this.ctx = context
    this.worldCache.width = Math.round((FIELD.width + WORLD_MARGIN_X * 2) * WORLD_RESOLUTION)
    this.worldCache.height = Math.round((FIELD.height + WORLD_MARGIN_Y * 2) * WORLD_RESOLUTION)
    this.drawWorldPitch()
    this.resize()
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize())
      this.resizeObserver.observe(canvas)
    }
    this.loop = new GameLoop({ update: (dt) => this.update(dt), render: () => this.draw() })
    this.loop.start()
  }

  resize = () => {
    const rect = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.max(1, Math.round(rect.width * this.dpr))
    this.canvas.height = Math.max(1, Math.round(rect.height * this.dpr))
    this.width = rect.width; this.height = rect.height
  }

  pointerMove(_clientX: number, _clientY: number) {}

  toField(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect()
    const scale = this.screenPerWorld()
    return {
      x: (clientX - rect.left - this.width / 2) / scale + this.camera.x,
      y: (clientY - rect.top - this.height / 2) / scale + this.camera.y,
    }
  }

  private update(dt: number) {
    this.time += dt
    this.updateCamera(dt)
    this.match.update(dt)
    this.shake = Math.max(0, this.shake - dt * 2.5)
    for (const particle of this.particles) {
      if (!particle.active) continue
      particle.life -= dt
      if (particle.life <= 0) { particle.active = false; continue }
      particle.x += particle.vx * dt; particle.y += particle.vy * dt; particle.vy += 45 * dt
    }
    const latest = this.match.state.logs[0]
    if (latest && latest.id !== this.lastLog) {
      this.lastLog = latest.id
      if (latest.text.includes('进球') || latest.text.includes('抢断') || latest.text.includes('射门') || latest.text.includes('解围')) {
        const ball = this.match.state.ball
        this.burst(this.screenX(ball.x), this.screenY(ball.y), latest.tone === 'bad' ? '#ff6b58' : '#d7ff55', latest.text.includes('进球') ? 48 : 18)
        this.shake = latest.text.includes('进球') ? .8 : .2
      }
    }
    this.trailClock += dt
    if (this.trailClock > .035 && !this.match.state.ball.ownerId) {
      this.trailClock = 0; this.trailIndex = (this.trailIndex + 1) % this.trail.length
      const point = this.trail[this.trailIndex]
      point.x = this.match.state.ball.x; point.y = this.match.state.ball.y; point.active = true
    }
  }

  private updateCamera(dt: number) {
    let targetWorldWidth: number
    let targetX = FIELD.width / 2
    let targetY = FIELD.height / 2
    if (this.match.state.phase === 'roster') {
      targetWorldWidth = Math.max(FIELD.width + 1.35, (FIELD.height + 1.35) * this.width / this.height)
    } else if (this.match.state.phase === 'playing') {
      const ball = this.match.state.ball
      const owner = this.match.state.players.find((p) => p.uid === ball.ownerId)
      const motionX = owner ? owner.vx : ball.vx
      const motionY = owner ? owner.vy : ball.vy
      const speed = Math.hypot(motionX, motionY)
      const zoom = 1 + clamp(speed * .045, 0, .38)
      targetWorldWidth = 8.6 / zoom
      targetX = ball.x + clamp(motionX * .09, -.72, .72)
      targetY = ball.y + clamp(motionY * .12, -.52, .52)
    } else return

    const widthBlend = 1 - Math.exp(-dt * 3.2)
    this.camera.worldWidth += (targetWorldWidth - this.camera.worldWidth) * widthBlend
    if (this.match.state.phase === 'playing') {
      targetX = clamp(targetX, -.35, FIELD.width + .35)
      targetY = clamp(targetY, -.25, FIELD.height + .25)
    }
    const followBlend = 1 - Math.exp(-dt * 5.2)
    this.camera.x += (targetX - this.camera.x) * followBlend
    this.camera.y += (targetY - this.camera.y) * followBlend
  }

  private screenPerWorld() { return this.width / this.camera.worldWidth }

  private screenX(x: number) { return (x - this.camera.x) * this.screenPerWorld() + this.width / 2 }
  private screenY(y: number) { return (y - this.camera.y) * this.screenPerWorld() + this.height / 2 }

  private applyCamera(ctx: CanvasRenderingContext2D) {
    const screenScale = this.screenPerWorld()
    const shakeX = this.shake > 0 ? Math.sin(this.time * 70) * this.shake * 5 : 0
    const shakeY = this.shake > 0 ? Math.cos(this.time * 61) * this.shake * 3 : 0
    ctx.setTransform(
      this.dpr * screenScale, 0, 0, this.dpr * screenScale,
      this.dpr * (this.width / 2 - this.camera.x * screenScale + shakeX),
      this.dpr * (this.height / 2 - this.camera.y * screenScale + shakeY),
    )
  }

  private burst(x: number, y: number, color: string, count: number) {
    let emitted = 0
    for (const particle of this.particles) {
      if (particle.active) continue
      const angle = emitted / count * Math.PI * 2 + this.time
      const speed = 35 + emitted % 7 * 10
      particle.active = true; particle.x = x; particle.y = y
      particle.vx = Math.cos(angle) * speed; particle.vy = Math.sin(angle) * speed - 25
      particle.life = .5 + emitted % 5 * .08; particle.color = color; particle.size = 2 + emitted % 4
      emitted += 1; if (emitted >= count) break
    }
  }

  private draw() {
    const drawStart = performance.now()
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, this.width, this.height)
    ctx.save()
    this.applyCamera(ctx)
    ctx.drawImage(
      this.worldCache,
      0, 0, this.worldCache.width, this.worldCache.height,
      -WORLD_MARGIN_X, -WORLD_MARGIN_Y,
      this.worldCache.width / WORLD_RESOLUTION,
      this.worldCache.height / WORLD_RESOLUTION,
    )
    if (this.match.state.phase !== 'roster') {
      this.drawTrail(ctx)
      const players = [...this.match.state.players].sort((a, b) => a.y - b.y)
      for (const player of players) this.drawPlayer(ctx, player)
      this.drawBall(ctx)
      if (this.match.state.passSelectUid) this.drawPassSelect(ctx)
    } else this.drawIdleMark(ctx)
    ctx.restore()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.drawParticles(ctx)
    const drawCost = performance.now() - drawStart
    this.renderMs += (drawCost - this.renderMs) * .08
    window.__GAME_READY__ = true
  }

  private drawWorldPitch() {
    const ctx = this.worldCache.getContext('2d')
    if (!ctx) return
    const res = WORLD_RESOLUTION
    const wx = (x: number) => (x + WORLD_MARGIN_X) * res
    const wy = (y: number) => (y + WORLD_MARGIN_Y) * res
    const left = wx(0), right = wx(FIELD.width), top = wy(0), bottom = wy(FIELD.height)
    const fieldW = right - left, fieldH = bottom - top
    const centerX = (left + right) / 2, centerY = (top + bottom) / 2
    ctx.clearRect(0, 0, this.worldCache.width, this.worldCache.height)
    ctx.fillStyle = '#071710'; ctx.fillRect(0, 0, this.worldCache.width, this.worldCache.height)
    const surround = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.max(this.worldCache.width, this.worldCache.height) * .72)
    surround.addColorStop(0, '#163729'); surround.addColorStop(1, '#071710')
    ctx.fillStyle = surround; ctx.fillRect(0, 0, this.worldCache.width, this.worldCache.height)
    ctx.fillStyle = '#173f32'; ctx.fillRect(left, top, fieldW, fieldH)
    const stripeWidth = fieldW / 14
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? '#194635' : '#1d4d3b'
      ctx.fillRect(left + i * stripeWidth, top, stripeWidth + 1, fieldH)
    }
    const gradient = ctx.createLinearGradient(0, top, 0, bottom)
    gradient.addColorStop(0, 'rgba(255,255,255,.045)'); gradient.addColorStop(1, 'rgba(0,0,0,.16)')
    ctx.fillStyle = gradient; ctx.fillRect(left, top, fieldW, fieldH)
    ctx.strokeStyle = 'rgba(230,244,219,.62)'; ctx.lineWidth = 3
    ctx.strokeRect(left, top, fieldW, fieldH)
    ctx.beginPath(); ctx.moveTo(centerX, top); ctx.lineTo(centerX, bottom); ctx.stroke()
    ctx.beginPath(); ctx.arc(centerX, centerY, fieldH * 9.15 / 68, 0, Math.PI * 2); ctx.stroke()
    ctx.fillStyle = 'rgba(230,244,219,.65)'; ctx.beginPath(); ctx.arc(centerX, centerY, 5, 0, Math.PI * 2); ctx.fill()

    const penaltyW = fieldW * 16.5 / 105, penaltyH = fieldH * 40.32 / 68
    const goalAreaW = fieldW * 5.5 / 105, goalAreaH = fieldH * 18.32 / 68
    ctx.strokeRect(left, centerY - penaltyH / 2, penaltyW, penaltyH)
    ctx.strokeRect(right - penaltyW, centerY - penaltyH / 2, penaltyW, penaltyH)
    ctx.strokeRect(left, centerY - goalAreaH / 2, goalAreaW, goalAreaH)
    ctx.strokeRect(right - goalAreaW, centerY - goalAreaH / 2, goalAreaW, goalAreaH)
    const leftSpot = left + fieldW * 11 / 105, rightSpot = right - fieldW * 11 / 105
    ctx.beginPath(); ctx.arc(leftSpot, centerY, 4, 0, Math.PI * 2); ctx.arc(rightSpot, centerY, 4, 0, Math.PI * 2); ctx.fill()
    const arcRadius = fieldH * 9.15 / 68, arcAngle = Math.acos(5.5 / 9.15)
    ctx.beginPath(); ctx.arc(leftSpot, centerY, arcRadius, -arcAngle, arcAngle); ctx.stroke()
    ctx.beginPath(); ctx.arc(rightSpot, centerY, arcRadius, Math.PI - arcAngle, Math.PI + arcAngle); ctx.stroke()
    const cornerRadius = fieldH / 68
    ctx.beginPath(); ctx.arc(left, top, cornerRadius, 0, Math.PI / 2); ctx.stroke()
    ctx.beginPath(); ctx.arc(right, top, cornerRadius, Math.PI / 2, Math.PI); ctx.stroke()
    ctx.beginPath(); ctx.arc(left, bottom, cornerRadius, -Math.PI / 2, 0); ctx.stroke()
    ctx.beginPath(); ctx.arc(right, bottom, cornerRadius, Math.PI, Math.PI * 1.5); ctx.stroke()
    this.drawWorldGoal(ctx, wx, wy, false); this.drawWorldGoal(ctx, wx, wy, true)
  }

  private drawWorldGoal(ctx: CanvasRenderingContext2D, wx: (x: number) => number, wy: (y: number) => number, rightSide: boolean) {
    const x = rightSide ? wx(FIELD.width) : wx(0)
    const dir = rightSide ? 1 : -1
    const gw = WORLD_RESOLUTION * .2, gy = wy(FIELD.goalTop), gh = wy(FIELD.goalBottom) - gy
    ctx.fillStyle = 'rgba(222,255,220,.09)'; ctx.fillRect(rightSide ? x : x - gw, gy, gw, gh)
    ctx.strokeStyle = 'rgba(240,249,233,.8)'; ctx.lineWidth = 3
    ctx.strokeRect(rightSide ? x : x - gw, gy, gw, gh)
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(240,249,233,.24)'
    for (let i = 1; i < 5; i++) {
      const yy = gy + gh * i / 5
      ctx.beginPath(); ctx.moveTo(rightSide ? x : x - gw, yy); ctx.lineTo(rightSide ? x + gw : x, yy); ctx.stroke()
    }
    ctx.beginPath(); ctx.moveTo(x + dir * gw, gy); ctx.lineTo(x + dir * gw, gy + gh); ctx.stroke()
  }

  private drawIdleMark(ctx: CanvasRenderingContext2D) {
    ctx.save(); ctx.translate(FIELD.width / 2, FIELD.height / 2); ctx.rotate(-.08)
    ctx.strokeStyle = 'rgba(215,255,85,.12)'; ctx.lineWidth = .025
    ctx.beginPath(); ctx.arc(0, 0, 1.25, 0, Math.PI * 2); ctx.stroke()
    ctx.fillStyle = 'rgba(215,255,85,.1)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = '900 italic .7px ui-sans-serif'; ctx.fillText('04 / 04', 0, 0); ctx.restore()
  }

  private drawTrail(ctx: CanvasRenderingContext2D) {
    if (this.match.state.ball.ownerId) { for (const point of this.trail) point.active = false; return }
    ctx.lineCap = 'round'
    for (let i = 0; i < this.trail.length; i++) {
      const index = (this.trailIndex + i) % this.trail.length
      const nextIndex = (index + 1) % this.trail.length
      const a = this.trail[index], b = this.trail[nextIndex]
      if (!a.active || !b.active) continue
      ctx.strokeStyle = `rgba(255,255,230,${i / this.trail.length * .2})`; ctx.lineWidth = .018 + i / this.trail.length * .038
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, player: Player) {
    const def = getDefinition(player.definitionId)
    let pos = this.smooth.get(player.uid)
    if (!pos) { pos = { x: player.x, y: player.y }; this.smooth.set(player.uid, pos) }
    const blend = .35
    pos.x += (player.x - pos.x) * blend; pos.y += (player.y - pos.y) * blend
    const x = pos.x, y = pos.y
    const worldH = this.camera.worldWidth * this.height / this.width
    const r = clamp(worldH * .034, .09, .175)
    const selected = player.controlled, owner = this.match.state.ball.ownerId === player.uid
    if (player.boostTimer > 0) {
      ctx.strokeStyle = 'rgba(215,255,85,.35)'; ctx.lineWidth = .045
      ctx.beginPath(); ctx.moveTo(x - player.facingX * r * 2.4, y - player.facingY * r * 2.4); ctx.lineTo(x, y); ctx.stroke()
    }
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y + r * .88, r * .95, r * .34, 0, 0, Math.PI * 2); ctx.fill()
    if (selected) {
      ctx.strokeStyle = '#d7ff55'; ctx.lineWidth = .025
      ctx.beginPath(); ctx.arc(x, y, r + .065 + Math.sin(this.time * 5) * .008, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#d7ff55'; ctx.beginPath(); ctx.moveTo(x, y - r - .12); ctx.lineTo(x - .055, y - r - .2); ctx.lineTo(x + .055, y - r - .2); ctx.closePath(); ctx.fill()
      ctx.strokeStyle = 'rgba(215,255,85,.6)'; ctx.lineWidth = .022
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + player.facingX * r * 1.7, y + player.facingY * r * 1.7); ctx.stroke()
    } else if (owner) {
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = .018; ctx.beginPath(); ctx.arc(x, y, r + .055, 0, Math.PI * 2); ctx.stroke()
    }
    const grad = ctx.createLinearGradient(x - r, y - r, x + r, y + r)
    grad.addColorStop(0, player.team === 'home' ? def.colors.primary : '#ff735f'); grad.addColorStop(1, player.team === 'home' ? def.colors.secondary : '#702f35')
    ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = player.team === 'home' ? '#0b2117' : '#4c1f27'; ctx.lineWidth = .028; ctx.stroke()
    ctx.fillStyle = player.team === 'home' && def.colors.primary === '#d7ff55' ? '#142117' : '#fff8e9'
    ctx.font = `900 ${r * .92}px ui-sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(def.number), x, y + r * .04)
    const labelSize = clamp(r * .48, .065, .095)
    ctx.font = `700 ${labelSize}px ui-sans-serif`
    const tw = ctx.measureText(def.name).width + .14, labelH = labelSize + .11
    ctx.fillStyle = 'rgba(5,20,14,.78)'; ctx.beginPath(); ctx.roundRect(x - tw / 2, y + r + .055, tw, labelH, .035); ctx.fill()
    ctx.fillStyle = '#f1f5e9'; ctx.fillText(def.name, x, y + r + .055 + labelH / 2)
    if (selected && this.match.state.charging) {
      ctx.strokeStyle = '#18251b'; ctx.lineWidth = .04; ctx.beginPath(); ctx.arc(x, y, r + .11, -Math.PI / 2, Math.PI * 1.5); ctx.stroke()
      ctx.strokeStyle = '#d7ff55'; ctx.lineWidth = .04; ctx.beginPath(); ctx.arc(x, y, r + .11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.match.state.shotCharge); ctx.stroke()
    }
  }

  private drawPassSelect(ctx: CanvasRenderingContext2D) {
    const owner = this.match.state.players.find((p) => p.uid === this.match.state.ball.ownerId)
    const target = this.match.state.players.find((p) => p.uid === this.match.state.passSelectUid)
    if (!owner || !target) return
    const pulse = .55 + Math.sin(this.time * 7) * .18
    ctx.strokeStyle = `rgba(215,255,85,${pulse})`
    ctx.lineWidth = .035
    ctx.setLineDash([.12, .09])
    ctx.beginPath(); ctx.moveTo(owner.x, owner.y); ctx.lineTo(target.x, target.y); ctx.stroke()
    ctx.setLineDash([])
    const r = .34 + Math.sin(this.time * 7) * .03
    ctx.beginPath(); ctx.arc(target.x, target.y, r, 0, Math.PI * 2); ctx.stroke()
    ctx.fillStyle = `rgba(215,255,85,${pulse * .35})`
    ctx.beginPath(); ctx.arc(target.x, target.y, .09, 0, Math.PI * 2); ctx.fill()
  }

  private drawBall(ctx: CanvasRenderingContext2D) {
    const ball = this.match.state.ball
    const worldH = this.camera.worldWidth * this.height / this.width
    const r = clamp(worldH * .011, .026, .052)
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(ball.x + r * .3, ball.y + r, r, r * .45, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#fffdf2'; ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#203229'; ctx.beginPath(); ctx.arc(ball.x, ball.y, r * .38, 0, Math.PI * 2); ctx.fill()
  }

  private drawParticles(ctx: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      if (!p.active) continue
      ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, p.size, p.size)
    }
    ctx.globalAlpha = 1
  }

  probe() {
    return {
      cameraX: this.camera.x, cameraY: this.camera.y, worldWidth: this.camera.worldWidth,
      ballX: this.screenX(this.match.state.ball.x), ballY: this.screenY(this.match.state.ball.y), renderMs: this.renderMs,
    }
  }

  dispose() { this.loop.stop(); this.resizeObserver?.disconnect() }
}

import { AudioSystem } from './audio'
import { DEFAULT_KEEPER, DEFAULT_OUTFIELD, FIELD, KEEPER_PLAYERS, MATCH_DURATION, OUTFIELD_PLAYERS, PLAYERS, STAT_MAX, getDefinition } from './data'
import { BADGES, addMaterialsAll, addShards, addXp, boostPercent, bumpTotals, buyPassive2, checkBadges, dailyDone, entryOf, hasPassive2, levelCost, levelMatCost, levelUp, levelCap, loadGrowth, markDailyDone, seasonProgress, setSeasonProgress, starCost, starMatCost, starUp, PASSIVE2_COST, PASSIVE2_STAR } from './growth'
import { storage } from './storage'
import type { AttackCategory, DefenseCategory, DuelChoice, DuelMove, DuelState, GameCommand, InputAction, MatchState, MoveElement, Player, PlayerDefinition, Skill, Snapshot, Team } from './types'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
const otherTeam = (team: Team): Team => team === 'home' ? 'away' : 'home'

function mulberry32(seed: number) {
  return () => {
    let t = seed += 0x6D2B79F5
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

export function createInitialSnapshot(selectedOutfield = DEFAULT_OUTFIELD, selectedKeeper = DEFAULT_KEEPER, muted = false): Snapshot {
  return {
    phase: 'menu', timeLeft: MATCH_DURATION, matchDuration: MATCH_DURATION,
    homeScore: 0, awayScore: 0, players: [],
    ball: { ownerId: null, x: 7, y: 4.55, vx: 0, vy: 0, pickupDelay: 0, lastTouchTeam: null, shotBy: null, goalIntent: false, keeperJudge: false },
    selectedId: null, locked: false, goalTimer: 0, message: '欢迎来到无限突破1·成长之路',
    logs: [], winner: null, muted, selectedOutfield: [...selectedOutfield], selectedKeeper, shotCharge: 0, charging: false,
    duel: null, passSelectUid: null, quickStart: false, challenge: null, revision: 0, fps: 60,
  }
}

const emptyInput: Record<InputAction, boolean> = {
  up: false, down: false, left: false, right: false, sprint: false,
  pass: false, shoot: false, tackle: false, skill1: false, skill2: false,
}

export class Match {
  state: MatchState
  private revision = 0
  private logId = 0
  private random = mulberry32(20261205)
  private input = { ...emptyInput }
  private emitClock = 0
  private fps = 60
  private lastPasserId: string | null = null
  private disposed = false
  private duelCooldown = 0
  private shotDuelOpen = false
  private passSelectTimer = 0
  private manualSwitchTimer = 0
  private oneTwo: { attackerUid: string; teammateUid: string; markerUid: string; startX: number; startY: number; targetX: number; targetY: number; timer: number; phase: 'out' | 'return' } | null = null
  private oneTwoSelectFor: string | null = null
  private duelPassPending: { attackerUid: string; defenderUid: string; move: string; intercept: number; label: string; specialName: string; counter: number } | null = null
  private dribbleWins: Record<string, number> = {}
  readonly audio = new AudioSystem()

  constructor(private emit: (snapshot: Snapshot) => void) {
    const saved = storage.get<{ outfield?: string[]; keeper?: string }>('selectedSquad', {})
    const outfield = Array.isArray(saved.outfield) && saved.outfield.length === 4 && saved.outfield.every((id) => OUTFIELD_PLAYERS.some((p) => p.id === id))
      ? saved.outfield : [...DEFAULT_OUTFIELD]
    const keeper = saved.keeper && KEEPER_PLAYERS.some((p) => p.id === saved.keeper) ? saved.keeper : DEFAULT_KEEPER
    this.state = createInitialSnapshot(outfield, keeper, this.audio.muted)
  }

  snapshot(): Snapshot {
    return {
      ...this.state,
      players: this.state.players.map((p) => ({ ...p, skillCooldowns: [...p.skillCooldowns] as [number, number] })),
      ball: { ...this.state.ball }, logs: this.state.logs.map((log) => ({ ...log })),
      selectedOutfield: [...this.state.selectedOutfield], selectedKeeper: this.state.selectedKeeper, duel: this.state.duel ? { ...this.state.duel } : null,
      revision: this.revision, fps: Math.round(this.fps),
    }
  }

  private changed() {
    this.revision += 1
    this.emit(this.snapshot())
  }

  private log(text: string, tone: 'neutral' | 'good' | 'bad' | 'skill' = 'neutral') {
    this.state.logs.unshift({ id: ++this.logId, text, tone })
    this.state.logs = this.state.logs.slice(0, 5)
  }

  private definition(player: Player): PlayerDefinition { return getDefinition(player.definitionId) }

  private makePlayer(definition: PlayerDefinition, team: Team, index: number, forceKeeper = false, statScale = 1): Player {
    const grownStats = Object.fromEntries(
      Object.entries(definition.stats).map(([key, value]) => [key, Math.min(STAT_MAX, Math.round(value * (1 + boostPercent(definition.id) / 100) * statScale))]),
    ) as unknown as PlayerDefinition['stats']
    const maxEnergy = Math.round(55 + grownStats.stamina * .0375)
    return {
      ...grownStats, uid: `${team}-${definition.id}`, definitionId: definition.id, team,
      x: 2.8, y: 1.63 + index * 1.63, vx: 0, vy: 0, facingX: team === 'home' ? 1 : -1, facingY: 0,
      energy: maxEnergy, maxEnergy,
      actionCooldown: 0, tackleCooldown: 0, boostTimer: 0, defenseTimer: 0,
      skillCooldowns: [0, 0], controlled: false, isKeeper: forceKeeper || !!definition.keeper,
    }
  }

  private setupMatch(outfield: string[], keeperId: string, challenge: { mode: 'daily' | 'season'; level: number } | null = null) {
    this.random = mulberry32(20261205 + Date.now() % 100000)
    /* 挑战赛事：对方全体属性按关卡提升 */
    const aiBoost = challenge ? (challenge.mode === 'daily' ? 1.15 : 1 + challenge.level * .07) : 1
    const home = outfield.map((id, index) => this.makePlayer(getDefinition(id), 'home', index))
    home.push(this.makePlayer(getDefinition(keeperId), 'home', outfield.length, true))
    const awayOutfield = ['wangs', 'liyc', 'wangrz', 'chenmh']
    const away = awayOutfield.map((id, index) => this.makePlayer(getDefinition(id), 'away', index, false, aiBoost))
    away.push(this.makePlayer(getDefinition(keeperId === 'han' ? 'cen' : 'han'), 'away', awayOutfield.length, true, aiBoost))
    this.state.players = [...home, ...away]
    this.state.quickStart = false
    this.state.challenge = challenge
    if (challenge) {
      this.log(challenge.mode === 'daily'
        ? '每日挑战开始！对手属性提升 15%，获胜可得大量养成材料！'
        : `赛季闯关 · 第 ${challenge.level} 关！对手属性提升 ${Math.round((aiBoost - 1) * 100)}%，通关解锁下一关！`, 'skill')
    }
    this.state.homeScore = 0; this.state.awayScore = 0; this.state.timeLeft = MATCH_DURATION
    this.state.winner = null; this.state.logs = []; this.state.phase = 'playing'; this.state.locked = false
    this.state.goalTimer = 0; this.state.shotCharge = 0; this.state.charging = false; this.state.duel = null
    this.state.passSelectUid = null; this.passSelectTimer = 0
    this.input = { ...emptyInput }
    this.lastPasserId = null; this.duelCooldown = 0; this.shotDuelOpen = false; this.manualSwitchTimer = 0
    this.oneTwo = null; this.oneTwoSelectFor = null; this.duelPassPending = null
    this.dribbleWins = {}
    this.resetPositions('home')
    this.log('动态实时比赛开始！WASD 移动，Enter 传球、F 射门。', 'good')
    this.audio.sfx('ui')
    this.changed()
  }

  private resetPositions(kickoff: Team) {
    const homePositions = [{ x: 3.38, y: 4.55 }, { x: 2.45, y: 1.75 }, { x: 2.45, y: 7.35 }, { x: 5.37, y: 4.55 }]
    this.state.players.forEach((player) => {
      if (player.isKeeper) {
        player.x = player.team === 'home' ? .72 : FIELD.width - .72
        player.y = 4.55; player.vx = 0; player.vy = 0
        player.facingX = player.team === 'home' ? 1 : -1; player.facingY = 0
        player.energy = player.maxEnergy; player.boostTimer = 0; player.defenseTimer = 0
        player.actionCooldown = 0; player.tackleCooldown = 0; player.skillCooldowns = [0, 0]
        return
      }
      const index = this.state.players.filter((p) => p.team === player.team && !p.isKeeper).indexOf(player)
      const source = homePositions[index]
      player.x = player.team === 'home' ? source.x : FIELD.width - source.x
      player.y = source.y; player.vx = 0; player.vy = 0
      player.facingX = player.team === 'home' ? 1 : -1; player.facingY = 0
      player.energy = player.maxEnergy; player.boostTimer = 0; player.defenseTimer = 0
      player.actionCooldown = 0; player.tackleCooldown = 0; player.skillCooldowns = [0, 0]
    })
    const owner = this.state.players.filter((p) => p.team === kickoff)[0]
    this.setBallOwner(owner, false)
    this.state.ball.vx = 0; this.state.ball.vy = 0; this.state.ball.shotBy = null
    this.state.selectedId = kickoff === 'home' ? owner.uid : this.state.players.find((p) => p.team === 'home')!.uid
    this.state.players.forEach((p) => { p.controlled = p.uid === this.state.selectedId })
    this.state.message = kickoff === 'home' ? '你的球权 · 向前推进！' : '对方开球 · 注意防守'
  }

  private controlled() { return this.state.players.find((p) => p.uid === this.state.selectedId) }

  private switchPlayer() {
    if (this.state.phase !== 'playing' || this.state.locked || this.state.duel || this.oneTwo) return
    const home = this.state.players.filter((p) => p.team === 'home')
    const index = home.findIndex((p) => p.uid === this.state.selectedId)
    const next = home[(index + 1) % home.length]
    this.manualSwitchTimer = 3
    this.state.selectedId = next.uid
    home.forEach((p) => { p.controlled = p.uid === next.uid })
    this.state.charging = false; this.state.shotCharge = 0
    this.state.message = `已切换至 ${this.definition(next).name}`
    this.audio.sfx('ui'); this.changed()
  }

  private keeperOf(team: Team): Player | undefined {
    return this.state.players.find((p) => p.team === team && p.isKeeper)
  }

  private keeperQuality(team: Team): number {
    const keeper = this.keeperOf(team)
    const base = (keeper ? keeper.defense * .0542 + keeper.steal * .0292 : 70) + (keeper?.definitionId === 'han' && hasPassive2('han') ? 6 : 0)
    return keeper && keeper.defenseTimer > 0 ? base + 22 : base
  }

  private setBallOwner(player: Player, autoSwitch = true) {
    this.state.ball.ownerId = player.uid
    this.state.ball.x = player.x; this.state.ball.y = player.y
    this.state.ball.vx = 0; this.state.ball.vy = 0; this.state.ball.shotBy = null
    this.shotDuelOpen = false
    if (autoSwitch && player.team === 'home') {
      this.state.selectedId = player.uid
      this.state.players.forEach((p) => { p.controlled = p.uid === player.uid })
      if (this.lastPasserId && this.lastPasserId !== player.uid) {
        const passer = this.state.players.find((p) => p.uid === this.lastPasserId)
        if (passer?.definitionId === 'luo') passer.energy = Math.min(passer.maxEnergy, passer.energy + 18)
      }
      this.lastPasserId = null
    }
  }

  private releaseBall(player: Player, vx: number, vy: number, shot: boolean, goalIntent = false) {
    this.state.ball.ownerId = null
    this.state.ball.x = player.x + player.facingX * .25
    this.state.ball.y = player.y + player.facingY * .25
    this.state.ball.vx = vx; this.state.ball.vy = vy
    this.state.ball.pickupDelay = .28
    this.state.ball.lastTouchTeam = player.team
    this.state.ball.shotBy = shot ? player.uid : null
    this.state.ball.goalIntent = goalIntent
    this.state.ball.keeperJudge = false
    if (shot && player.team === 'away' && this.shotPathClear(player)) this.openShotDuel(player)
    else if (shot) this.state.ball.keeperJudge = true
  }

  private bestPassTarget(player: Player) {
    const teammates = this.passCandidates(player)
    const forward = player.team === 'home' ? 1 : -1
    return teammates.reduce((best, candidate) => {
      const dx = candidate.x - player.x, dy = candidate.y - player.y
      const dist = Math.hypot(dx, dy) || 1
      const direction = (dx * player.facingX + dy * player.facingY) / dist
      const score = direction * 2 + (candidate.x - player.x) * forward * .35 + candidate.pass * .001 - dist * .12
      return !best || score > best.score ? { player: candidate, score } : best
    }, null as { player: Player; score: number } | null)?.player ?? null
  }

  private passTo(player: Player, target: Player, skill?: Skill) {
    const lead = skill ? .42 : .24 + player.pass * .00011
    const tx = target.x + target.vx * lead, ty = target.y + target.vy * lead
    const dx = tx - player.x, dy = ty - player.y
    const length = Math.hypot(dx, dy) || 1
    const speed = skill ? 9.2 : 6.3 + player.pass * .0022
    this.releaseBall(player, dx / length * speed, dy / length * speed, false)
    player.facingX = dx / length; player.facingY = dy / length
    player.actionCooldown = .2
    player.energy = Math.max(0, player.energy - 3)
    this.lastPasserId = player.uid
    this.state.message = skill ? `${this.definition(player).name} · ${skill.name}！` : `${this.definition(player).name} 传给 ${this.definition(target).name}`
    this.log(this.state.message, skill ? 'skill' : 'neutral')
    this.audio.sfx('pickup')
    return true
  }

  private pass(player: Player, skill?: Skill) {
    if (this.state.ball.ownerId !== player.uid || player.actionCooldown > 0) return false
    const target = this.bestPassTarget(player)
    if (!target) return false
    return this.passTo(player, target, skill)
  }

  private passCandidates(player: Player) {
    return this.state.players.filter((p) => p.team === player.team && p.uid !== player.uid && !p.isKeeper)
  }

  private beginPassSelect(player: Player) {
    const target = this.bestPassTarget(player)
    if (!target) { this.state.message = '没有可传球的队友'; this.changed(); return }
    this.state.passSelectUid = target.uid
    this.passSelectTimer = 3
    this.state.locked = true
    this.state.message = `时间已暂停 · 传球目标：${this.definition(target).name} · A/D 或 ←/→ 切换 · 再按 Enter 确认`
    this.audio.sfx('ui')
    this.changed()
  }

  private cyclePassSelect(player: Player, step: number) {
    const candidates = this.passCandidates(player)
    if (!candidates.length) return
    const index = candidates.findIndex((p) => p.uid === this.state.passSelectUid)
    const next = candidates[(index + step + candidates.length) % candidates.length]
    this.state.passSelectUid = next.uid
    this.passSelectTimer = 3
    this.state.message = `传球目标：${this.definition(next).name} · 再按 Enter 确认`
    this.audio.sfx('ui')
    this.changed()
  }

  private beginOneTwoSelect(player: Player) {
    const target = this.bestPassTarget(player)
    if (!target) { this.state.message = '附近没有可以配合的队友'; this.changed(); return }
    this.oneTwoSelectFor = player.uid
    this.state.passSelectUid = target.uid
    this.passSelectTimer = 3
    this.state.locked = true
    this.state.message = `二过一配合 · 做球队友：${this.definition(target).name} · A/D 或 ←/→ 切换 · 再按 Enter 确认`
    this.audio.sfx('ui')
    this.changed()
  }

  private beginDuelPassSelect(attacker: Player, pending: { attackerUid: string; defenderUid: string; move: string; intercept: number; label: string; specialName: string; counter: number }) {
    const target = this.bestPassTarget(attacker)
    if (!target) {
      /* 没有可传队友时直接判定被拦截 */
      const defender = this.state.players.find((p) => p.uid === pending.defenderUid)
      if (defender) this.setBallOwner(defender)
      this.state.message = `${this.definition(attacker).name} 的${pending.label}被断下：附近没有接应队友`
      this.log(this.state.message, 'bad'); this.audio.sfx('hit')
      return
    }
    this.duelPassPending = pending
    this.state.passSelectUid = target.uid
    this.passSelectTimer = 4
    this.state.locked = true
    this.state.message = `临场决断 · ${pending.label} · 传球目标：${this.definition(target).name} · A/D 或 ←/→ 切换 · Enter 确认`
    this.audio.sfx('ui')
    this.changed()
  }

  private resolveDuelPass(target: Player) {
    const pending = this.duelPassPending
    if (!pending) return
    this.duelPassPending = null
    const attacker = this.state.players.find((p) => p.uid === pending.attackerUid)
    const defender = this.state.players.find((p) => p.uid === pending.defenderUid)
    if (!attacker) return
    if (this.random() * 100 < pending.intercept && defender) {
      this.setBallOwner(defender)
      this.state.message = `${this.definition(defender).name} 拦截了 ${this.definition(attacker).name} 的${pending.label} · ${pending.intercept}%`
      this.log(this.state.message, 'bad')
      this.audio.sfx('hit')
      return
    }
    attacker.actionCooldown = 0
    if (this.passTo(attacker, target)) {
      this.state.message = `${this.definition(attacker).name} ${pending.specialName || pending.label}找到 ${this.definition(target).name}${this.counterText(pending.counter)}`
      this.log(this.state.message, 'good')
      this.audio.sfx('move')
    }
  }

  private startOneTwo(attacker: Player, teammate: Player) {
    const forward = attacker.team === 'home' ? 1 : -1
    const opponents = this.state.players.filter((p) => p.team !== attacker.team && !p.isKeeper)
    const marker = opponents.reduce((best, p) => distance(p, attacker) < distance(best, attacker) ? p : best, opponents[0])
    const tx = clamp((marker ? marker.x : attacker.x) + forward * 1.2, .6, FIELD.width - .6)
    const ty = clamp(marker ? marker.y : attacker.y, .8, FIELD.height - .8)
    this.oneTwo = { attackerUid: attacker.uid, teammateUid: teammate.uid, markerUid: marker?.uid ?? '', startX: attacker.x, startY: attacker.y, targetX: tx, targetY: ty, timer: 4.2, phase: 'out' }
    if (marker) { marker.vx += forward * 2.2; marker.vy += (marker.y - attacker.y) * .6; marker.actionCooldown = Math.max(marker.actionCooldown, .45) }
    this.passTo(attacker, teammate)
    attacker.facingX = forward; attacker.facingY = 0
    attacker.actionCooldown = .2
    this.manualSwitchTimer = 4.2
    this.state.message = `${this.definition(attacker).name} 与 ${this.definition(teammate).name} 打出二过一！`
    this.log(this.state.message, 'skill')
  }

  private updateOneTwo(dt: number) {
    const seq = this.oneTwo
    if (!seq) return
    seq.timer -= dt
    const attacker = this.state.players.find((p) => p.uid === seq.attackerUid)
    const teammate = this.state.players.find((p) => p.uid === seq.teammateUid)
    if (seq.timer <= 0 || !attacker || !teammate) { this.oneTwo = null; return }
    if (seq.phase === 'out' && this.state.ball.ownerId === seq.teammateUid && Math.hypot(attacker.x - seq.targetX, attacker.y - seq.targetY) < .8) {
      this.passTo(teammate, attacker)
      seq.phase = 'return'
    } else if (seq.phase === 'return' && this.state.ball.ownerId === seq.attackerUid) {
      attacker.boostTimer = Math.max(attacker.boostTimer, .8)
      this.state.message = `${this.definition(attacker).name} 二过一后重新拿球！`
      this.log(this.state.message, attacker.team === 'home' ? 'good' : 'bad')
      this.audio.sfx('move')
      this.oneTwo = null
    }
  }

  private requestPass(player: Player) {
    if (this.state.ball.ownerId !== player.uid || (player.actionCooldown > 0 && !this.duelPassPending && !this.state.passSelectUid)) return
    const oneTwo = this.oneTwoSelectFor === player.uid
    if (!this.state.passSelectUid) { if (oneTwo) this.beginOneTwoSelect(player); else this.beginPassSelect(player); return }
    const target = this.state.players.find((p) => p.uid === this.state.passSelectUid)
    this.state.passSelectUid = null
    this.state.locked = false
    if (this.duelPassPending) {
      if (target) this.resolveDuelPass(target)
      return
    }
    this.oneTwoSelectFor = null
    if (target && target.team === player.team) {
      if (oneTwo) this.startOneTwo(player, target)
      else this.passTo(player, target)
    } else if (oneTwo) this.state.message = '二过一配合失败'
    else this.pass(player)
  }

  getShotChance(player: Player, bonus = 0) {
    const dist = player.team === 'home' ? FIELD.width - player.x : player.x
    const marker = this.state.players.filter((p) => p.team !== player.team).reduce((best, p) => Math.min(best, distance(p, player)), 99)
    const passive = (player.definitionId === 'lin' ? 10 : 0) + (player.definitionId === 'wangrz' ? 8 : 0) + (player.definitionId === 'wangs' && hasPassive2('wangs') ? 8 : 0) + (player.definitionId === 'wangrz' && hasPassive2('wangrz') ? 8 : 0)
    return Math.round(clamp(40 + player.shoot * .046 - dist * 4 - 18 - (marker < .9 ? 10 : 0) + passive + bonus, 10, 95))
  }

  private shoot(player: Player, skill?: Skill, mods?: { chanceBonus?: number; speedBonus?: number; label?: string }) {
    if (this.state.ball.ownerId !== player.uid || player.actionCooldown > 0) return false
    const charge = 1
    const direction = player.team === 'home' ? 1 : -1
    const dist = player.team === 'home' ? FIELD.width - player.x : player.x
    const chance = this.getShotChance(player, (skill?.power ?? 0) + (mods?.chanceBonus ?? 0))
    const goalIntent = this.random() * 100 < chance
    const spread = goalIntent ? .35 : 1.3
    const targetY = clamp(4.55 + player.facingY * .65 + (this.random() - .5) * spread, FIELD.goalTop + .1, FIELD.goalBottom - .1)
    const targetX = direction === 1 ? 14.3 : -.3
    const dx = targetX - player.x, dy = targetY - player.y
    const length = Math.hypot(dx, dy) || 1
    const speed = 7 + player.shoot * .0029 + charge * 2 + (skill?.power ?? 0) * .025 + (mods?.speedBonus ?? 0)
    this.releaseBall(player, dx / length * speed, dy / length * speed, true, goalIntent)
    player.actionCooldown = .35
    player.energy = Math.max(0, player.energy - 5)
    this.state.shotCharge = 0; this.state.charging = false
    this.state.message = `${mods?.label ?? skill ? (mods?.label ?? skill!.name) + ' · ' : ''}射门 ${chance}% · ${dist < 3 ? '近距离打门！' : '皮球飞向球门！'}`
    this.log(this.state.message, skill ? 'skill' : 'neutral')
    this.audio.sfx('explosion')
    return true
  }

  private clearBall(player: Player) {
    if (this.state.ball.ownerId !== player.uid) return false
    const direction = player.team === 'home' ? 1 : -1
    const escapeY = clamp(4.55 + (this.random() - .5) * 2.4, 1.21, 7.88)
    const dy = escapeY - player.y
    const length = Math.hypot(direction, dy * .22) || 1
    this.releaseBall(player, direction / length * 8, dy * .22 / length * 8, false)
    player.energy = Math.max(0, player.energy - 4)
    player.actionCooldown = .45
    this.state.message = `${this.definition(player).name} 大脚解围！`
    this.log(this.state.message, 'neutral')
    this.audio.sfx('explosion')
    return true
  }

  private tackle(player: Player, skill?: Skill, automatic = false) {
    const owner = this.state.players.find((p) => p.uid === this.state.ball.ownerId)
    if (!owner || owner.team === player.team || player.tackleCooldown > 0) return false
    const range = skill?.id === 'su-tackle' ? 1.55 : skill ? 1.25 : automatic ? .5 : .88
    if (distance(player, owner) > range) return false
    const toOwnerX = owner.x - player.x, toOwnerY = owner.y - player.y
    const behindDot = toOwnerX * player.facingX + toOwnerY * player.facingY
    if (behindDot < 0) {
      player.tackleCooldown = automatic ? .85 : .65
      if (!automatic) {
        this.state.message = '对方处于你的防守盲区（背后 180°），无法出脚抢断'
        this.log(this.state.message, 'bad')
        this.audio.sfx('ui')
      }
      return false
    }
    const bonus = (skill?.power ?? 0) + (player.defenseTimer > 0 ? 25 : 0)
    const resistance = owner.boostTimer > 0 ? 25 : 0
    const chance = Math.round(clamp(40 + (player.steal - owner.dribble - owner.defense * .021) * .0567 + (bonus - resistance) * .68 + (player.definitionId === 'chenmh' && hasPassive2('chenmh') ? 5 : 0) - (owner.definitionId === 'yuanym' && hasPassive2('yuanym') ? 5 : 0), 12, 94))
    const success = this.random() * 100 < chance
    player.tackleCooldown = automatic ? .85 : .65
    player.actionCooldown = .25
    if (success) {
      this.setBallOwner(player)
      owner.boostTimer = 0
      this.state.message = `${this.definition(player).name} 抢断成功 · ${chance}%`
      this.log(this.state.message, player.team === 'home' ? 'good' : 'bad')
      this.audio.sfx('hit')
    } else {
      if (owner.definitionId === 'xing') owner.energy = Math.min(owner.maxEnergy, owner.energy + 12)
      else if (owner.definitionId === 'chensc') owner.energy = Math.min(owner.maxEnergy, owner.energy + (hasPassive2('chensc') ? 18 : 12))
      this.state.message = `${this.definition(owner).name} 摆脱抢断`
      this.audio.sfx('move')
    }
    return true
  }

  private useSkill(player: Player, index: 0 | 1) {
    if (this.state.phase !== 'playing' || this.state.locked || player.actionCooldown > 0) return
    const skill = this.definition(player).skills[index]
    const energyCost = skill.cost * 10
    if (player.skillCooldowns[index] > 0 || player.energy < energyCost) {
      this.state.message = player.skillCooldowns[index] > 0 ? `${skill.name} 尚在冷却` : '体能不足，稍作恢复再发动技能'
      this.changed(); return
    }
    let activated = true
    if (skill.kind === 'shot') activated = this.shoot(player, skill)
    else if (skill.kind === 'pass') activated = this.pass(player, skill)
    else if (skill.kind === 'tackle') activated = this.tackle(player, skill)
    else if (skill.kind === 'dribble') {
      if (this.state.ball.ownerId !== player.uid) activated = false
      else {
        player.boostTimer = skill.id === 'xing-dribble' ? 1.6 : 1.15
        player.actionCooldown = .15
        this.state.message = `${this.definition(player).name} · ${skill.name}！`
      }
    } else if (skill.id === 'shi-block') {
      player.defenseTimer = 4; this.state.message = '石岳展开铁壁防守 · 4 秒'
    } else if (skill.id === 'qin-support') {
      this.state.players.filter((p) => p.team === player.team).forEach((p) => { p.energy = Math.min(p.maxEnergy, p.energy + 25) })
      this.state.message = '全域指挥 · 全队体能恢复'
    } else if (skill.id === 'su-support') {
      const teammates = this.state.players.filter((p) => p.team === player.team && p.uid !== player.uid)
      const target = teammates.reduce((best, p) => distance(p, player) < distance(best, player) ? p : best, teammates[0])
      player.energy = Math.min(player.maxEnergy, player.energy + 20)
      if (target) target.energy = Math.min(target.maxEnergy, target.energy + 30)
      this.state.message = '体能分配 · 自己与最近队友恢复'
    }
    if (!activated) {
      this.state.message = skill.kind === 'tackle' ? '附近没有可抢断的持球者' : '需要先控制足球'
      this.changed(); return
    }
    player.energy = Math.max(0, player.energy - energyCost)
    player.skillCooldowns[index] = 6 + index * 2 + (skill.kind === 'support' ? 3 : 0)
    this.log(this.state.message, 'skill')
    this.audio.sfx('pickup'); this.changed()
  }

  private steer(player: Player, targetX: number, targetY: number, speed: number, dt: number) {
    const dx = targetX - player.x, dy = targetY - player.y
    const length = Math.hypot(dx, dy)
    const desiredX = length > .08 ? dx / length * speed : 0
    const desiredY = length > .08 ? dy / length * speed : 0
    const blend = Math.min(1, dt * 8)
    player.vx += (desiredX - player.vx) * blend
    player.vy += (desiredY - player.vy) * blend
    if (length > .08) { player.facingX = dx / length; player.facingY = dy / length }
  }

  private updateAutoSelect() {
    if (this.state.locked || this.state.duel || this.oneTwo) return
    const ball = this.state.ball
    const owner = this.state.players.find((p) => p.uid === ball.ownerId)
    const current = this.state.players.find((p) => p.uid === this.state.selectedId)
    let desired: Player | undefined
    if (this.manualSwitchTimer > 0 && current) desired = current
    else if (owner && owner.team === 'home') desired = owner
    else if (current?.isKeeper) desired = current
    else {
      const candidates = this.state.players.filter((p) => p.team === 'home' && !p.isKeeper)
      let best = current ?? candidates[0]
      let bestDistance = distance(best, ball)
      for (const candidate of candidates) {
        const d = distance(candidate, ball)
        if (d < bestDistance - .2) { best = candidate; bestDistance = d }
      }
      desired = best
    }
    if (desired && (desired.uid !== this.state.selectedId || this.state.players.some((p) => p.controlled !== (p.uid === desired.uid)))) {
      this.state.selectedId = desired.uid
      this.state.players.forEach((p) => { p.controlled = p.uid === desired.uid })
      this.state.charging = false; this.state.shotCharge = 0; this.state.passSelectUid = null; this.state.locked = false
    }
  }

  private updateControlled(dt: number) {
    const player = this.controlled()
    if (!player) return
    const seq = this.oneTwo
    if (seq && player.uid === seq.attackerUid) {
      const dx = seq.targetX - player.x, dy = seq.targetY - player.y
      const dist = Math.hypot(dx, dy) || 1
      player.facingX = dx / dist; player.facingY = dy / dist
      player.boostTimer = Math.max(player.boostTimer, .12)
      const speed = dist < .15 ? 0 : 2.35 + player.speed * .00083
      const blend = Math.min(1, dt * 10)
      player.vx += (dx / dist * speed - player.vx) * blend
      player.vy += (dy / dist * speed - player.vy) * blend
      return
    }
    let dx = Number(this.input.right) - Number(this.input.left)
    let dy = Number(this.input.down) - Number(this.input.up)
    const length = Math.hypot(dx, dy)
    if (length > 0) { dx /= length; dy /= length; player.facingX = dx; player.facingY = dy }
    else if (player.boostTimer > 0) { dx = player.facingX; dy = player.facingY }
    const sprinting = this.input.sprint && length > 0 && player.energy > 1
    let speed = 1.9 + player.speed * .00067 + player.dribble * .00017
    if (sprinting) speed *= 1.48
    if (player.boostTimer > 0) speed *= 1.75
    const sprintCost = player.definitionId === 'su' ? 8 : player.definitionId === 'chensc' ? (hasPassive2('chensc') ? 5 : 8) : 13
    if (sprinting) player.energy = Math.max(0, player.energy - sprintCost * dt)
    const blend = Math.min(1, dt * 12)
    player.vx += (dx * speed - player.vx) * blend
    player.vy += (dy * speed - player.vy) * blend
  }

  private updateAI(dt: number) {
    const owner = this.state.players.find((p) => p.uid === this.state.ball.ownerId)
    const home = this.state.players.filter((p) => p.team === 'home')
    const away = this.state.players.filter((p) => p.team === 'away')
    for (const player of this.state.players) {
      if (player.controlled) continue
      if (player.isKeeper) {
        if (owner?.uid === player.uid && player.actionCooldown <= 0) this.pass(player)
        const goalX = player.team === 'home' ? .72 : FIELD.width - .72
        const rush = player.defenseTimer > 0 ? 1.6 : 0
        const targetX = goalX + (player.team === 'home' ? 1 : -1) * rush
        const targetY = clamp(this.state.ball.y, FIELD.goalTop - .1, FIELD.goalBottom + .1)
        this.steer(player, targetX, targetY, 1.7 + player.speed * .0005, dt)
        continue
      }
      const team = player.team === 'home' ? home : away
      const outfield = team.filter((p) => !p.isKeeper)
      const index = outfield.indexOf(player)
      const laneY = [4.55, 1.75, 7.35, 3.62][index]
      const forward = player.team === 'home' ? 1 : -1
      const speed = 1.55 + player.speed * .00058 + (player.boostTimer > 0 ? 1.5 : 0)
      if (owner?.uid === player.uid) {
        const goalX = player.team === 'home' ? 13.75 : .25
        const goalDistance = player.team === 'home' ? FIELD.width - player.x : player.x
        if (goalDistance < 4.55 && player.actionCooldown <= 0 && !this.oneTwo) {
          if (player.definitionId === 'wangs' && player.skillCooldowns[0] <= 0 && player.energy >= 20) this.useSkill(player, 0)
          else this.shoot(player)
          continue
        }
        const pressure = this.state.players.filter((p) => p.team !== player.team).reduce((best, p) => Math.min(best, distance(p, player)), 99)
        if (pressure < .72 && player.actionCooldown <= 0 && !this.oneTwo && this.random() < dt * 2.2) this.pass(player)
        else this.steer(player, goalX, clamp(4.55 + (laneY - 4.55) * .4, 3.49, 5.61), speed, dt)
      } else if (!owner || owner.team !== player.team) {
        const seq = this.oneTwo
        if (seq && player.uid === seq.teammateUid && this.state.ball.ownerId !== seq.teammateUid) {
          this.steer(player, this.state.ball.x, this.state.ball.y, speed * 1.15, dt)
          continue
        }
        if (seq && player.uid === seq.markerUid) {
          this.steer(player, seq.startX, seq.startY, speed * .72, dt)
          continue
        }
        const chaser = outfield.reduce((best, p) => distance(p, this.state.ball) < distance(best, this.state.ball) ? p : best, outfield[0])
        if (player.uid === chaser.uid) this.steer(player, this.state.ball.x, this.state.ball.y, speed * 1.08, dt)
        else {
          const baseX = player.team === 'home' ? 4.3 : 9.7
          this.steer(player, baseX + (owner ? owner.x - 7 : 0) * .22, laneY, speed * .85, dt)
        }
        if (owner && owner.team !== player.team && !(owner.controlled && distance(player, owner) < .52)) this.tackle(player, undefined, true)
      } else {
        const targetX = clamp(owner.x + forward * (1.2 + index * .35), 1.4, 12.6)
        const targetY = clamp(laneY + (owner.y - 4.55) * .25, 1.05, 8.03)
        this.steer(player, targetX, targetY, speed * .9, dt)
      }
    }
  }

  private updatePlayers(dt: number) {
    for (const player of this.state.players) {
      player.actionCooldown = Math.max(0, player.actionCooldown - dt)
      player.tackleCooldown = Math.max(0, player.tackleCooldown - dt)
      player.boostTimer = Math.max(0, player.boostTimer - dt)
      player.defenseTimer = Math.max(0, player.defenseTimer - dt)
      player.skillCooldowns[0] = Math.max(0, player.skillCooldowns[0] - dt)
      player.skillCooldowns[1] = Math.max(0, player.skillCooldowns[1] - dt)
      const regen = (player.definitionId === 'su' ? 12 : 8) + player.pass * .0017 + player.stamina * .0029
      if (!this.input.sprint || !player.controlled) player.energy = Math.min(player.maxEnergy, player.energy + regen * dt)
      if (player.isKeeper) {
        const minX = player.team === 'home' ? .35 : 12.35
        const maxX = player.team === 'home' ? 1.85 + (player.defenseTimer > 0 ? 1.6 : 0) : 13.65
        player.x = clamp(player.x + player.vx * dt, minX, maxX)
        player.y = clamp(player.y + player.vy * dt, FIELD.goalTop - .4, FIELD.goalBottom + .4)
        continue
      }
      player.x = clamp(player.x + player.vx * dt, .49, 13.51)
      player.y = clamp(player.y + player.vy * dt, .49, 8.61)
    }
    const seqSep = this.oneTwo
    for (let i = 0; i < this.state.players.length; i++) {
      for (let j = i + 1; j < this.state.players.length; j++) {
        const a = this.state.players[i], b = this.state.players[j]
        if (seqSep && (a.uid === seqSep.attackerUid || b.uid === seqSep.attackerUid)) continue
        const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy)
        if (dist > 0 && dist < .46) {
          const push = (.46 - dist) * .5, nx = dx / dist, ny = dy / dist
          a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push
        }
      }
    }
    this.checkDuelCollisions()
  }

  private openDuel(kind: DuelState['kind'], attacker: Player, defender: Player | null) {
    const attackName = this.definition(attacker).name
    const defenseName = defender ? this.definition(defender).name : '门将'
    const userAttacks = kind === 'carrier' || kind === 'keeperAttack'
    const twoStep = kind === 'carrier' || kind === 'keeperAttack' || kind === 'carrierDefense'
    const titles: Record<DuelState['kind'], string> = {
      carrier: kind === 'carrier' && attacker.team === 'home' ? `${attackName} 遭遇贴身逼抢` : `${defenseName} 正面拦截持球者`,
      carrierDefense: `${defenseName} 正面拦截持球者`,
      keeperAttack: `${attackName} 面对出击门将`,
      keeperDefense: `${attackName} 直面空当`,
      shot: `${attackName} 起脚，射门线路无人封堵`,
    }
    const details: Record<DuelState['kind'], string> = {
      carrier: userAttacks ? '时间已暂停。先选择进攻方向，再挑选具体动作。克制关系：力克技 · 技克速 · 速克力。每次贴身有 50% 概率看破对方大项，看破后 25% 概率看破小项。' : '时间已暂停。判断对方持球者的进攻方向。',
      carrierDefense: '时间已暂停。先选择防守大项（争抢 / 防传），再挑选具体动作。克制关系：力克技 · 技克速 · 速克力。每次贴身有 50% 概率看破对方大项，看破后 25% 概率看破小项。',
      keeperAttack: '时间已暂停。先选择进攻方向，再挑选具体动作。克制关系：力克技 · 技克速 · 速克力。每次贴身有 50% 概率看破对方大项，看破后 25% 概率看破小项。',
      keeperDefense: '时间已暂停。门将出击，选择封堵突破或封死射门。',
      shot: '时间已暂停。选择门将的扑救方式。',
    }
    this.state.duel = {
      kind, attackerUid: attacker.uid, defenderUid: defender?.uid ?? null, title: titles[kind], detail: details[kind],
      stage: twoStep ? 'category' : 'move', attackCategory: null, defenseCategory: null,
      aiPlan: null, aiSeeCategory: false, aiSeeMove: false, reveal: { category: null, move: null },
    }
    if (twoStep) {
      const opponent = userAttacks ? defender : attacker
      const aiPlan = userAttacks ? this.aiDefensePick(opponent!) : this.aiAttackPick(attacker)
      const userPlayer = userAttacks ? attacker : defender
      const seeCategory = this.random() < .5
      /* 徐宗煒被动「五黑洞察」：看破小项概率翻倍 */
      const seeMoveRate = userPlayer?.definitionId === 'xuzw' ? (hasPassive2('xuzw') ? .75 : .5) : .25
      const seeMove = seeCategory && this.random() < seeMoveRate
      const aiSeeCategory = this.random() < .5
      const aiSeeMove = aiSeeCategory && this.random() < .25
      this.state.duel.aiPlan = aiPlan
      this.state.duel.aiSeeCategory = aiSeeCategory
      this.state.duel.aiSeeMove = aiSeeMove
      this.state.duel.reveal = {
        category: seeCategory ? this.categoryLabel(aiPlan.cat) : null,
        move: seeMove ? this.moveLabel(aiPlan.move) : null,
      }
    }
    this.state.locked = true
    this.state.passSelectUid = null
    this.state.charging = false; this.state.shotCharge = 0
    this.input = { ...emptyInput }
    this.audio.sfx('ui')
    this.changed()
  }

  private checkDuelCollisions() {
    if (this.state.locked || this.state.duel || this.duelCooldown > 0 || this.state.goalTimer > 0) return
    const owner = this.state.players.find((p) => p.uid === this.state.ball.ownerId)
    if (!owner || owner.isKeeper) return
    const goalDistance = owner.team === 'home' ? FIELD.width - owner.x : owner.x
    if (goalDistance < 1.1 && Math.abs(owner.y - 4.55) < 1.0) {
      if (owner.team === 'home' && owner.controlled) {
        const keeper = this.state.players.filter((p) => p.team === 'away').reduce((best, p) => distance(p, owner) < distance(best, owner) ? p : best)
        this.openDuel('keeperAttack', owner, keeper)
      } else if (owner.team === 'away') {
        const defenders = this.state.players.filter((p) => p.team === 'home')
        const defender = defenders.find((p) => p.controlled) ?? defenders.reduce((best, p) => distance(p, owner) < distance(best, owner) ? p : best)
        this.openDuel('keeperDefense', owner, defender)
      }
      return
    }
    const opponents = this.state.players.filter((p) => p.team !== owner.team)
    const defender = opponents.find((p) => distance(p, owner) < .48)
    if (!defender) return
    if (owner.team === 'home' && owner.controlled) this.openDuel('carrier', owner, defender)
    else if (owner.team === 'away' && defender.controlled) this.openDuel('carrierDefense', owner, defender)
  }

  private shotPathClear(shooter: Player) {
    const targetX = shooter.team === 'home' ? FIELD.width : 0
    const targetY = 4.55
    const vx = targetX - shooter.x, vy = targetY - shooter.y
    const lengthSq = vx * vx + vy * vy
    return this.state.players.every((player) => {
      if (player.uid === shooter.uid) return true
      const t = clamp(((player.x - shooter.x) * vx + (player.y - shooter.y) * vy) / lengthSq, 0, 1)
      const px = shooter.x + vx * t, py = shooter.y + vy * t
      return distance(player, { x: px, y: py }) > .36
    })
  }

  private openShotDuel(shooter: Player) {
    if (this.shotDuelOpen || this.state.locked || this.state.duel) return
    this.shotDuelOpen = true
    this.openDuel('shot', shooter, null)
  }

  /* —— 力技速克制：力克技、技克速、速克力 —— */
  private moveElement(move: DuelMove): MoveElement {
    if (move.endsWith('special')) return 'skill'
    const powerMoves: DuelMove[] = ['tackle-power', 'block-power', 'dribble-cut', 'pass-lob', 'shot-power']
    const speedMoves: DuelMove[] = ['tackle-speed', 'block-speed', 'dribble-split', 'pass-ground', 'shot-quick']
    if (powerMoves.includes(move)) return 'power'
    if (speedMoves.includes(move)) return 'speed'
    return 'skill'
  }

  private elementBeats(a: MoveElement, b: MoveElement) {
    return (a === 'power' && b === 'skill') || (a === 'skill' && b === 'speed') || (a === 'speed' && b === 'power')
  }

  private counterText(counter: number) {
    if (counter > 0) return ' · 克制对手 +12%'
    if (counter < 0) return ' · 被克制 -12%'
    return ''
  }

  private specialistOf(player: Player, kind: Skill['kind']): Skill | undefined {
    return this.definition(player).skills.find((s) => s.kind === kind)
  }

  private useSpecialist(player: Player, kind: Skill['kind']): { name: string; bonus: number } {
    const skill = this.specialistOf(player, kind)
    if (!skill) return { name: '', bonus: 0 }
    const cost = skill.cost * 10
    if (player.energy < cost) return { name: `${skill.name}（体能不足）`, bonus: 0 }
    player.energy = Math.max(0, player.energy - cost)
    return { name: skill.name, bonus: 18 }
  }

  private aiDefensePick(defender: Player): { cat: DefenseCategory; move: DuelMove } {
    const cat: DefenseCategory = this.random() < .55 ? 'contest' : 'blockpass'
    const moves: Record<DefenseCategory, DuelMove[]> = {
      contest: ['tackle-power', 'tackle-skill', 'tackle-speed'],
      blockpass: ['block-power', 'block-skill', 'block-speed'],
    }
    const list = moves[cat]
    return { cat, move: list[Math.floor(this.random() * list.length)] }
  }

  private aiAttackPick(attacker: Player): { cat: AttackCategory; move: DuelMove } {
    const goalDistance = attacker.team === 'home' ? FIELD.width - attacker.x : attacker.x
    const wShoot = attacker.shoot * (goalDistance < 5 ? 1.7 : .55)
    const wDribble = attacker.dribble, wPass = attacker.pass
    const total = wShoot + wDribble + wPass
    const roll = this.random() * total
    const cat: AttackCategory = roll < wShoot ? 'shoot' : roll < wShoot + wDribble ? 'dribble' : 'pass'
    const moves: Record<AttackCategory, DuelMove[]> = {
      shoot: ['shot-power', 'shot-drop', 'shot-quick'],
      dribble: ['dribble-lob', 'dribble-split', 'dribble-cut'],
      pass: ['pass-lob', 'pass-ground', 'pass-through'],
    }
    const list = moves[cat]
    return { cat, move: list[Math.floor(this.random() * list.length)] }
  }

  private pickDuelCategory(category: AttackCategory | DefenseCategory) {
    const duel = this.state.duel
    if (!duel || duel.stage !== 'category') return
    const userAttacks = duel.kind === 'carrier' || duel.kind === 'keeperAttack'
    if (userAttacks) {
      if (category !== 'shoot' && category !== 'dribble' && category !== 'pass') return
      duel.attackCategory = category as AttackCategory
      duel.detail = `已选择「${category === 'shoot' ? '射门' : category === 'dribble' ? '过人' : '传球'}」· 再挑选具体动作（力克技 · 技克速 · 速克力）`
    } else {
      if (category !== 'contest' && category !== 'blockpass') return
      duel.defenseCategory = category
      duel.detail = `已选择「${category === 'contest' ? '争抢' : '防传'}」· 再挑选具体动作（力克技 · 技克速 · 速克力）`
    }
    duel.stage = 'move'
    this.audio.sfx('ui')
    this.changed()
  }

  /** AI 看破玩家选择后的针对性变招 */
  private aiCounterPick(userAttacks: boolean, userMove: DuelMove, userPlayer: Player, plan: { cat: AttackCategory | DefenseCategory; move: DuelMove }): { cat: AttackCategory | DefenseCategory; move: DuelMove } {
    const userElem = this.userMoveElement(userMove, userPlayer)
    if (userAttacks) {
      const cat: DefenseCategory = userMove.startsWith('pass') ? 'blockpass' : 'contest'
      const moves: DuelMove[] = cat === 'blockpass' ? ['block-power', 'block-skill', 'block-speed'] : ['tackle-power', 'tackle-skill', 'tackle-speed']
      const counter = moves.find((m) => this.elementBeats(this.moveElement(m), userElem))
      if (counter) return { cat, move: counter }
      return plan.cat === cat ? plan : { cat, move: moves[Math.floor(this.random() * moves.length)] }
    }
    const all: DuelMove[] = ['shot-power', 'shot-drop', 'shot-quick', 'dribble-lob', 'dribble-split', 'dribble-cut', 'pass-lob', 'pass-ground', 'pass-through']
    const candidates = all.filter((m) => this.elementBeats(this.moveElement(m), userElem))
    const pool = candidates.length ? candidates : all
    const move = pool[Math.floor(this.random() * pool.length)]
    const cat: AttackCategory = move.startsWith('shot') ? 'shoot' : move.startsWith('dribble') ? 'dribble' : 'pass'
    return { cat, move }
  }

  /** AI 只看破大项时的类别针对 */
  private aiCategoryAdapt(userAttacks: boolean, userMove: DuelMove, plan: { cat: AttackCategory | DefenseCategory; move: DuelMove }): { cat: AttackCategory | DefenseCategory; move: DuelMove } {
    if (userAttacks) {
      const desired: DefenseCategory = userMove.startsWith('pass') ? 'blockpass' : 'contest'
      if (plan.cat === desired) return plan
      const moves: DuelMove[] = desired === 'blockpass' ? ['block-power', 'block-skill', 'block-speed'] : ['tackle-power', 'tackle-skill', 'tackle-speed']
      return { cat: desired, move: moves[Math.floor(this.random() * moves.length)] }
    }
    const avoid: AttackCategory = userMove.startsWith('block') ? 'pass' : userMove.startsWith('tackle') ? 'dribble' : 'shoot'
    if (plan.cat !== avoid) return plan
    const cats: AttackCategory[] = (['shoot', 'dribble', 'pass'] as AttackCategory[]).filter((c) => c !== avoid)
    const cat = cats[Math.floor(this.random() * cats.length)]
    const moves: Record<AttackCategory, DuelMove[]> = {
      shoot: ['shot-power', 'shot-drop', 'shot-quick'],
      dribble: ['dribble-lob', 'dribble-split', 'dribble-cut'],
      pass: ['pass-lob', 'pass-ground', 'pass-through'],
    }
    const list = moves[cat]
    return { cat, move: list[Math.floor(this.random() * list.length)] }
  }

  private resolveMoveDuel(move: DuelMove) {
    const duel = this.state.duel
    if (!duel || duel.stage !== 'move') return
    const attacker = this.state.players.find((p) => p.uid === duel.attackerUid)
    if (!attacker) { this.finishDuel(); return }
    const defenseTeam = otherTeam(attacker.team)
    const fallbackDefender = this.state.players.filter((p) => p.team === defenseTeam).reduce((best, p) => distance(p, attacker) < distance(best, attacker) ? p : best)
    const defender = this.state.players.find((p) => p.uid === duel.defenderUid) ?? fallbackDefender
    const userAttacks = duel.kind === 'carrier' || duel.kind === 'keeperAttack'
    const plan = duel.aiPlan ?? (userAttacks ? this.aiDefensePick(defender) : this.aiAttackPick(attacker))
    const ai = duel.aiSeeMove ? this.aiCounterPick(userAttacks, move, userAttacks ? attacker : defender, plan)
      : duel.aiSeeCategory ? this.aiCategoryAdapt(userAttacks, move, plan) : plan
    if (userAttacks) {
      const aiDef = ai as { cat: DefenseCategory; move: DuelMove }
      const counter = this.duelCounter(move, attacker, aiDef.move)
      this.resolveAttackMove(attacker, defender, move, aiDef, counter)
    } else {
      const aiAtk = ai as { cat: AttackCategory; move: DuelMove }
      const counter = this.duelCounter(move, defender, aiAtk.move)
      this.resolveDefenseMove(attacker, defender, move, aiAtk, counter)
    }
    if (this.state.duel === duel) this.finishDuel()
  }

  private userMoveElement(move: DuelMove, player: Player): MoveElement {
    if (!move.endsWith('special')) return this.moveElement(move)
    const kind: Skill['kind'] = move.startsWith('dribble') ? 'dribble' : move.startsWith('pass') ? 'pass' : move.startsWith('shot') ? 'shot' : 'tackle'
    return this.specialistOf(player, kind)?.element ?? 'skill'
  }

  /* 徐翊峰被动「五星锋芒」：临场决断基础成功率 +5 */
  private star5Bonus(player: Player) { return player.definitionId === 'xuyf' ? (hasPassive2('xuyf') ? 10 : 5) : 0 }

  private movePower(player: Player, category: 'dribble' | 'shoot' | 'pass' | 'contest' | 'blockpass', element: MoveElement): number {
    const p = player.power, t = player.technique, s = player.speed
    switch (category) {
      case 'dribble':
        return element === 'power' ? p * .5 + player.dribble * .5 : element === 'speed' ? s * .5 + player.dribble * .5 : player.dribble * .5 + t * .5
      case 'shoot':
        return element === 'power' ? p * .75 + player.shoot * .25 : element === 'skill' ? t * .75 + player.shoot * .25 : s * .75 + player.shoot * .25
      case 'pass':
        return element === 'power' ? player.pass * .75 + p * .25 : element === 'skill' ? player.pass * .75 + t * .25 : player.pass * .75 + s * .25
      case 'blockpass':
        return element === 'power' ? player.defense * .75 + p * .25 : element === 'skill' ? player.defense * .75 + t * .25 : player.defense * .75 + s * .25
      case 'contest':
        return element === 'power' ? player.steal * .5 + p * .5 : element === 'speed' ? player.steal * .5 + s * .5 : player.steal * .5 + t * .5
    }
  }

  private moveCategoryOf(move: DuelMove): 'dribble' | 'shoot' | 'pass' | 'contest' | 'blockpass' {
    if (move.startsWith('shot')) return 'shoot'
    if (move.startsWith('dribble')) return 'dribble'
    if (move.startsWith('pass')) return 'pass'
    if (move.startsWith('block')) return 'blockpass'
    return 'contest'
  }

  private categoryLabel(cat: AttackCategory | DefenseCategory): string {
    return cat === 'shoot' ? '射门' : cat === 'dribble' ? '过人' : cat === 'pass' ? '传球' : cat === 'contest' ? '争抢' : '防传'
  }

  private moveLabel(move: DuelMove): string {
    const labels: Record<string, string> = {
      'tackle-power': '铲球（力）', 'tackle-skill': '勾球（技）', 'tackle-speed': '滑球（速）',
      'block-power': '封堵（力）', 'block-skill': '卡位（技）', 'block-speed': '中断（速）',
      'dribble-lob': '挑球（技）', 'dribble-split': '人球分过（速）', 'dribble-cut': '内扣（力）',
      'pass-lob': '高传（力）', 'pass-ground': '贴地（速）', 'pass-through': '穿球（技）',
      'shot-power': '重射（力）', 'shot-drop': '急坠球（技）', 'shot-quick': '急速球（速）', 'pass-auto': '直塞（技）',
    }
    return labels[move] ?? '专技'
  }

  private duelCounter(userMove: DuelMove, userPlayer: Player, aiMove: DuelMove) {
    const userElem = this.userMoveElement(userMove, userPlayer)
    const aiElem = this.moveElement(aiMove)
    return this.elementBeats(userElem, aiElem) ? 12 : this.elementBeats(aiElem, userElem) ? -12 : 0
  }

  private resolveAttackMove(attacker: Player, defender: Player, move: DuelMove, ai: { cat: DefenseCategory; move: DuelMove }, counter: number) {
    const attackName = this.definition(attacker).name
    const defenseName = this.definition(defender).name
    const vsKeeper = this.state.duel?.kind === 'keeperAttack'
    const category = move.startsWith('shot') ? 'shoot' : move.startsWith('dribble') ? 'dribble' : 'pass'

    if (category === 'dribble') {
      let branchMod = 0, label = '挑球'
      if (move === 'dribble-split') { branchMod = 2; label = '人球分过' }
      if (move === 'dribble-cut') { branchMod = 5; label = '内扣' }
      let specialName = ''
      if (move === 'dribble-special') {
        const special = this.useSpecialist(attacker, 'dribble')
        branchMod += special.bonus; specialName = special.name; label = special.name || '过人'
      }
      const atkElem = this.userMoveElement(move, attacker)
      const atkPow = this.movePower(attacker, 'dribble', atkElem)
      const defPow = this.movePower(defender, this.moveCategoryOf(ai.move) === 'blockpass' ? 'blockpass' : 'contest', this.moveElement(ai.move))
      const chance = Math.round(clamp(58 + (atkPow - defPow) * .05 + counter + branchMod + this.star5Bonus(attacker) + (attacker.definitionId === 'liyc' && hasPassive2('liyc') ? 5 : 0), 10, 95))
      if (this.random() * 100 < chance) {
        this.dribbleWins[attacker.definitionId] = (this.dribbleWins[attacker.definitionId] ?? 0) + 1
        attacker.boostTimer = move === 'dribble-split' ? 1.55 : 1
        attacker.actionCooldown = .1
        const bx = defender.x - attacker.x, by = defender.y - attacker.y
        const bl = Math.hypot(bx, by) || 1
        attacker.x = clamp(defender.x + bx / bl * .62, .49, 13.51)
        attacker.y = clamp(defender.y + by / bl * .62, .49, 8.61)
        attacker.vx = attacker.facingX * (move === 'dribble-split' ? 4.6 : 3.8); attacker.vy = attacker.facingY * (move === 'dribble-split' ? 4.6 : 3.8)
        if (move === 'dribble-cut') { defender.vx = -attacker.facingX * 2.4; defender.vy = -attacker.facingY * 2.4 }
        this.state.message = `${attackName} ${specialName || label}晃过 ${defenseName} · ${chance}%${this.counterText(counter)}`
        this.log(this.state.message, 'good')
        this.audio.sfx('move')
      } else {
        this.setBallOwner(defender)
        this.state.message = vsKeeper ? `门将出击将球没收 · ${100 - chance}%` : `${defenseName} 抢断成功 · ${100 - chance}%`
        this.log(this.state.message, 'bad')
        this.audio.sfx('hit')
      }
      return
    }

    if (category === 'pass') {
      if (move === 'pass-onetwo') {
        this.finishDuel()
        this.beginOneTwoSelect(attacker)
        return
      }
      let intercept = 14
      let label = '高传'
      const passElem = this.userMoveElement(move, attacker)
      const defElem = this.moveElement(ai.move)
      intercept += (this.movePower(defender, 'blockpass', defElem) - this.movePower(attacker, 'pass', passElem)) * .02
      intercept -= this.star5Bonus(attacker)
      if (this.elementBeats(defElem, passElem)) intercept += 30
      if (this.elementBeats(passElem, defElem)) intercept -= 12
      if (move === 'pass-lob') { if (ai.move === 'block-power') intercept = 0; label = '高传' }
      if (move === 'pass-ground') { intercept *= .5; label = '贴地' }
      if (move === 'pass-through') { intercept -= 8; label = '穿球' }
      if (move === 'pass-auto') { intercept -= 10; label = '直塞' }
      let specialName = ''
      if (move === 'pass-special') {
        const special = this.useSpecialist(attacker, 'pass')
        intercept = special.bonus > 0 ? 0 : intercept; specialName = special.name; label = special.name || '传球'
      }
      intercept = Math.round(clamp(intercept, 0, 85))
      /* 决断传球：由玩家亲自选择传球目标，时间保持冻结 */
      this.finishDuel()
      this.beginDuelPassSelect(attacker, { attackerUid: attacker.uid, defenderUid: defender.uid, move, intercept, label, specialName, counter })
      return
    }

    // category === 'shoot'
    const mods: { chanceBonus: number; speedBonus: number; label: string } = { chanceBonus: 0, speedBonus: 0, label: '重射' }
    if (move === 'shot-drop') { mods.chanceBonus = 8; mods.label = '急坠' }
    if (move === 'shot-quick') { mods.chanceBonus = 4; mods.speedBonus = .8; mods.label = '急速' }
    if (move === 'shot-power') { mods.speedBonus = 1.2; mods.label = '重射' }
    if (move === 'shot-special') {
      const special = this.useSpecialist(attacker, 'shot')
      mods.chanceBonus += special.bonus > 0 ? 10 : 0; mods.speedBonus += .8; mods.label = special.name || '射门'
    }
    if (counter < 0) mods.speedBonus -= .8
    attacker.actionCooldown = 0
    if (!this.shoot(attacker, undefined, mods)) this.setBallOwner(defender)
  }

  private resolveDefenseMove(attacker: Player, defender: Player, move: DuelMove, ai: { cat: AttackCategory; move: DuelMove }, counter: number) {
    const attackName = this.definition(attacker).name
    const defenseName = this.definition(defender).name

    if (ai.cat === 'dribble') {
      let branchMod = 0, label = '勾球'
      if (move === 'tackle-power') { branchMod = 5; label = '铲球' }
      if (move === 'tackle-speed') { branchMod = 3; label = '滑球' }
      if (move === 'block-power') { branchMod = -6; label = '封堵' }
      if (move === 'block-speed') { branchMod = -4; label = '中断' }
      if (move === 'block-skill') { branchMod = -5; label = '卡位' }
      let specialName = ''
      if (move === 'tackle-special') {
        const special = this.useSpecialist(defender, 'tackle')
        branchMod += special.bonus; specialName = special.name; label = special.name || '抢断'
      }
      const atkElem = this.moveElement(ai.move)
      const defElem = this.userMoveElement(move, defender)
      const atkPow = this.movePower(attacker, 'dribble', atkElem)
      const defPow = this.movePower(defender, this.moveCategoryOf(move) === 'blockpass' ? 'blockpass' : 'contest', defElem)
      const chance = Math.round(clamp(55 + (defPow - atkPow) * .05 + counter + branchMod + this.star5Bonus(defender) - (defender.definitionId === 'martin' && hasPassive2('martin') ? 5 : 0), 8, 95))
      if (this.random() * 100 < chance) {
        this.setBallOwner(defender)
        this.state.message = `${defenseName} ${specialName || label}断下 ${attackName} · ${chance}%${this.counterText(counter)}`
        this.log(this.state.message, 'good')
        this.audio.sfx('hit')
      } else {
        this.dribbleWins[attacker.definitionId] = (this.dribbleWins[attacker.definitionId] ?? 0) + 1
        const bx = defender.x - attacker.x, by = defender.y - attacker.y
        const bl = Math.hypot(bx, by) || 1
        attacker.x = clamp(defender.x + bx / bl * .62, .49, 13.51)
        attacker.y = clamp(defender.y + by / bl * .62, .49, 8.61)
        attacker.vx = attacker.facingX * 3.8; attacker.vy = attacker.facingY * 3.8
        attacker.boostTimer = .95
        this.state.message = `${attackName} 晃过 ${defenseName} 完成突破`
        this.log(this.state.message, 'bad')
        this.audio.sfx('move')
      }
      return
    }

    if (ai.cat === 'pass') {
      const rightCat = move.startsWith('block')
      const defElem = this.userMoveElement(move, defender)
      const powerTerm = (this.movePower(defender, rightCat ? 'blockpass' : 'contest', defElem) - this.movePower(attacker, 'pass', this.moveElement(ai.move))) * .02
      let intercept = (rightCat ? 34 : 16) + counter + powerTerm + this.star5Bonus(defender)
      let label = '封堵'
      if (move === 'block-skill') { intercept += 2; label = '卡位' }
      if (move === 'block-speed') { intercept += 8; label = '中断' }
      if (move === 'block-power') { intercept += 6; label = '封堵' }
      if (move.startsWith('tackle')) label = '争抢'
      intercept = Math.round(clamp(intercept, 5, 85))
      if (this.random() * 100 < intercept) {
        this.setBallOwner(defender)
        this.state.message = `${defenseName} ${label}断下传球 · ${intercept}%${this.counterText(counter)}`
        this.log(this.state.message, 'good')
        this.audio.sfx('hit')
      } else {
        attacker.actionCooldown = 0
        this.pass(attacker)
        this.state.message = `${attackName} 送出传球，${defenseName} 没能断下`
        this.log(this.state.message, 'bad')
      }
      return
    }

    // ai.cat === 'shoot'
    let branchMod = 0, label = '封堵'
    if (move === 'tackle-power') { branchMod = 4; label = '铲球' }
    if (move === 'tackle-skill') { branchMod = 2; label = '勾球' }
    if (move === 'block-power') { branchMod = 3; label = '封堵' }
    if (move === 'block-skill') { branchMod = 5; label = '卡位' }
    if (move === 'block-speed') { branchMod = 2; label = '中断' }
    if (move === 'tackle-speed') { branchMod = 0; label = '滑球' }
    if (move.startsWith('tackle') === false && move.startsWith('block') === false) branchMod = 0
    const wrongCat = move.startsWith('block') ? -12 : 0
    let specialName = ''
    if (move === 'tackle-special') {
      const special = this.useSpecialist(defender, 'tackle')
      branchMod += special.bonus; specialName = special.name; label = special.name || '封堵射门'
    }
    const defElem = this.userMoveElement(move, defender)
    const defPow = this.movePower(defender, this.moveCategoryOf(move) === 'blockpass' ? 'blockpass' : 'contest', defElem)
    const atkPow = this.movePower(attacker, 'shoot', this.moveElement(ai.move))
    const chance = Math.round(clamp(48 + (defPow - atkPow) * .02 + counter + branchMod + wrongCat + this.star5Bonus(defender), 5, 90))
    if (this.random() * 100 < chance) {
      this.setBallOwner(defender)
      this.state.message = `${defenseName} ${specialName || label}封出射门 · ${chance}%${this.counterText(counter)}`
      this.log(this.state.message, 'good')
      this.audio.sfx('hit')
    } else {
      attacker.actionCooldown = 0
      this.shoot(attacker)
    }
  }

  private resolveDuel(choice: DuelChoice) {
    const duel = this.state.duel
    if (!duel) return
    const attacker = this.state.players.find((p) => p.uid === duel.attackerUid)
    if (!attacker) { this.finishDuel(); return }

    if (duel.kind === 'keeperDefense' || duel.kind === 'carrierDefense') {
      const defenseTeam = otherTeam(attacker.team)
      const fallbackDefender = this.state.players.filter((p) => p.team === defenseTeam).reduce((best, p) => distance(p, attacker) < distance(best, attacker) ? p : best)
      const defender = this.state.players.find((p) => p.uid === duel.defenderUid) ?? fallbackDefender
      if (choice === 'antiDribble' && defender) {
        const chance = Math.round(clamp(55 + (defender.steal * .0375 + defender.defense * .0188 - attacker.dribble * .0375) * .45, 15, 92))
        if (this.random() * 100 < chance) {
          this.setBallOwner(defender)
          this.state.message = `${this.definition(defender).name} 卡住突破路线 · ${chance}%`
          this.log(this.state.message, 'good')
          this.audio.sfx('hit')
        } else {
          this.dribbleWins[attacker.definitionId] = (this.dribbleWins[attacker.definitionId] ?? 0) + 1
          const bx = defender.x - attacker.x, by = defender.y - attacker.y
          const bl = Math.hypot(bx, by) || 1
          attacker.x = clamp(defender.x + bx / bl * .62, .49, 13.51)
          attacker.y = clamp(defender.y + by / bl * .62, .49, 8.61)
          attacker.vx = attacker.facingX * 3.8; attacker.vy = attacker.facingY * 3.8
          attacker.boostTimer = .95
          this.state.message = `${this.definition(attacker).name} 完成突破`
          this.log(this.state.message, 'bad')
          this.audio.sfx('move')
        }
      } else if (choice === 'antiShot' && defender) {
        const chance = Math.round(clamp(48 + (defender.defense + defender.steal * .6 - attacker.shoot) * .0292, 12, 88))
        if (this.random() * 100 < chance) {
          this.setBallOwner(defender)
          this.state.message = `${this.definition(defender).name} 提前封堵射门 · ${chance}%`
          this.log(this.state.message, 'good')
          this.audio.sfx('hit')
        } else {
          attacker.actionCooldown = 0
          this.shoot(attacker)
        }
      }
    } else if (duel.kind === 'shot') {
      const keeper = this.keeperOf('home')
      const shooter = this.state.players.find((p) => p.uid === duel.attackerUid)
      const quality = this.keeperQuality('home')
      const xuyfGk = keeper?.definitionId === 'xuyf'
      /* 禁区判定：以我方球门（x=0）为基准的禁区矩形 */
      const inBox = shooter ? shooter.x < 2.4 && Math.abs(shooter.y - 4.55) < 2.8 : true
      /* 守恒：射门力量越大，守门成功率越高；平时扑球与接球概率相同 */
      const baseChance = Math.round(clamp(58 + (quality - 72) * .25 + (shooter?.power ?? 0) * .012, 35, 95))
      if (choice === 'dive') {
        /* 徐翊峰被动「最后的希望」：对方在禁区外射门，扑球必定成功 */
        const chance = xuyfGk && !inBox ? 100 : baseChance
        if (this.random() * 100 < chance) {
          this.state.ball.vx = Math.abs(this.state.ball.vx) * .42
          this.state.ball.vy += (this.random() - .5) * 2.3
          this.state.ball.shotBy = null; this.state.ball.pickupDelay = .2
          this.state.message = chance >= 100 ? '徐翊峰 · 最后的希望！禁区外射门被稳稳扑出' : `门将飞身侧扑 · ${chance}%`
          this.log(this.state.message, 'good')
          this.audio.sfx('hit')
        } else {
          this.state.message = `扑救慢了半拍 · ${100 - chance}%`
          this.log(this.state.message, 'bad')
        }
      } else if (choice === 'catch') {
        const chance = baseChance
        if (this.random() * 100 < chance) {
          const receiver = keeper ?? this.state.players.find((p) => p.team === 'home')!
          this.setBallOwner(receiver)
          this.state.message = `门将稳稳接住射门 · ${chance}%`
          this.log(this.state.message, 'good')
          this.audio.sfx('pickup')
        } else if (keeper?.definitionId === 'cen' && hasPassive2('cen') && this.random() < .4) {
          /* 岑寂第二被动「永不脱手」：脱手瞬间仍将球挡出 */
          this.state.ball.vx = Math.abs(this.state.ball.vx) * .42
          this.state.ball.vy += (this.random() - .5) * 2.3
          this.state.ball.shotBy = null; this.state.ball.pickupDelay = .2
          this.state.message = '岑寂 · 永不脱手！脱手瞬间仍将球挡出'
          this.log(this.state.message, 'good')
          this.audio.sfx('hit')
        } else {
          this.state.message = `接球脱手 · ${100 - chance}%`
          this.log(this.state.message, 'bad')
        }
      }
    }
    if (this.state.duel === duel) this.finishDuel()
  }

  private finishDuel() {
    this.state.duel = null
    this.state.locked = false
    this.duelCooldown = 1.35
    this.changed()
  }

  private updateBall(dt: number) {
    const ball = this.state.ball
    ball.pickupDelay = Math.max(0, ball.pickupDelay - dt)
    if (ball.ownerId) {
      const owner = this.state.players.find((p) => p.uid === ball.ownerId)
      if (!owner) { ball.ownerId = null; return }
      ball.x = owner.x + owner.facingX * .3
      ball.y = owner.y + owner.facingY * .3
      return
    }
    ball.x += ball.vx * dt; ball.y += ball.vy * dt
    const drag = Math.pow(.32, dt)
    ball.vx *= drag; ball.vy *= drag
    if (ball.y < .2 || ball.y > 8.9) {
      ball.y = clamp(ball.y, .2, 8.9); ball.vy *= -.72
    }
    const inGoalMouth = ball.y > FIELD.goalTop && ball.y < FIELD.goalBottom
    if (inGoalMouth && (ball.x < -.05 || ball.x > 14.05)) {
      const scoringTeam: Team = ball.x > 14 ? 'home' : 'away'
      this.score(scoringTeam); return
    }
    if (!inGoalMouth && (ball.x < .2 || ball.x > 13.8)) {
      ball.x = clamp(ball.x, .2, 13.8); ball.vx *= -.72
    }
    if (ball.keeperJudge && Math.hypot(ball.vx, ball.vy) > 2) {
      const shooter = this.state.players.find((p) => p.uid === ball.shotBy)
      const towardHomeGoal = ball.vx < 0
      const nearLine = towardHomeGoal ? ball.x < 1.1 : ball.x > 12.9
      if (nearLine && ball.y > FIELD.goalTop - .12 && ball.y < FIELD.goalBottom + .12) {
        const defendingTeam: Team = towardHomeGoal ? 'home' : 'away'
        const keeper = this.keeperOf(defendingTeam)
        const quality = this.keeperQuality(defendingTeam)
        const passiveBoost = keeper?.definitionId === 'han' ? 6 : 0
        /* 守恒：射门力量越大，守门成功率越高 */
        const powerTerm = (shooter?.power ?? 0) * .012
        /* 徐翊峰被动「最后的希望」：对方在禁区外起脚必被扑出 */
        const inBox = shooter ? (towardHomeGoal ? shooter.x < 2.4 : shooter.x > FIELD.width - 2.4) && Math.abs(shooter.y - 4.55) < 2.8 : true
        const certainSave = keeper?.definitionId === 'xuyf' && !inBox
        const chance = Math.round(clamp(58 + passiveBoost + (quality - 72) * .3 + powerTerm, 30, 92))
        ball.keeperJudge = false
        if (certainSave || this.random() * 100 < chance) {
          const catchIt = !certainSave && this.random() < .35
          if (catchIt && keeper) {
            this.setBallOwner(keeper)
            this.state.message = `门将稳稳接住射门 · ${chance}%`
            this.log(this.state.message, defendingTeam === 'home' ? 'good' : 'bad')
            this.audio.sfx('pickup')
          } else {
            ball.vx = (towardHomeGoal ? 1 : -1) * Math.abs(ball.vx) * .42
            ball.vy += (this.random() - .5) * 2.3
            ball.shotBy = null; ball.pickupDelay = .2
            this.state.message = certainSave ? '徐翊峰 · 最后的希望！禁区外射门被稳稳扑出' : `门将飞身侧扑，把球挡出 · ${chance}%`
            this.log(this.state.message, defendingTeam === 'home' ? 'good' : 'bad')
            this.audio.sfx('hit')
          }
        } else if (keeper?.definitionId === 'cen' && hasPassive2('cen') && this.random() < .4) {
          ball.vx = (towardHomeGoal ? 1 : -1) * Math.abs(ball.vx) * .42
          ball.vy += (this.random() - .5) * 2.3
          ball.shotBy = null; ball.pickupDelay = .2
          this.state.message = '岑寂 · 永不脱手！脱手瞬间仍将球挡出'
          this.log(this.state.message, defendingTeam === 'home' ? 'good' : 'bad')
          this.audio.sfx('hit')
        } else {
          this.state.message = `门将扑救慢了半拍 · ${100 - chance}%`
          this.log(this.state.message, defendingTeam === 'home' ? 'bad' : 'good')
        }
      }
    }
    if (ball.pickupDelay <= 0 && Math.hypot(ball.vx, ball.vy) < 8.5) {
      const seq = this.oneTwo
      let nearest: Player | null = null
      let nearestDistance = .44
      for (const player of this.state.players) {
        if (seq && player.uid !== (seq.phase === 'out' ? seq.teammateUid : seq.attackerUid)) continue
        const d = distance(player, ball)
        if (d < nearestDistance) { nearest = player; nearestDistance = d }
      }
      if (nearest) {
        this.setBallOwner(nearest)
        this.state.message = `${this.definition(nearest).name} 控制足球`
        this.audio.sfx('move')
      }
    }
  }

  private score(team: Team) {
    if (this.state.locked) return
    if (team === 'home') this.state.homeScore += 1
    else this.state.awayScore += 1
    const scorer = this.state.players.find((p) => p.uid === this.state.ball.shotBy)
    this.state.message = `⚽ ${scorer ? this.definition(scorer).name + ' ' : ''}进球！`
    this.log(this.state.message, team === 'home' ? 'good' : 'bad')
    this.state.locked = true; this.state.goalTimer = 1.35
    this.state.ball.vx = 0; this.state.ball.vy = 0; this.state.ball.ownerId = null
    this.state.charging = false; this.state.shotCharge = 0
    this.audio.sfx('explosion'); this.changed()
  }

  private finishMatch() {
    this.state.phase = 'gameover'; this.state.locked = true; this.state.duel = null
    this.state.winner = this.state.homeScore === this.state.awayScore ? 'draw' : this.state.homeScore > this.state.awayScore ? 'home' : 'away'
    /* 经验结算：胜负 + 进球 + 成功过人，出场球员每人一份 */
    const resultXp = this.state.winner === 'home' ? 50 : this.state.winner === 'draw' ? 20 : 10
    const dribbles = Object.values(this.dribbleWins).reduce((sum, count) => sum + count, 0)
    const pool = resultXp + this.state.homeScore * 15 + dribbles * 5
    /* 碎片结算：按胜负发放，用于球员突破升星 */
    const resultShards = this.state.winner === 'home' ? 6 : this.state.winner === 'draw' ? 4 : 2
    this.state.players.filter((p) => p.team === 'home').forEach((p) => { addXp(p.definitionId, pool); addShards(p.definitionId, resultShards) })
    /* 累计数据 + 徽章 */
    bumpTotals({ matches: 1, wins: this.state.winner === 'home' ? 1 : 0, goals: this.state.homeScore, dribbles })
    let extra = ''
    /* 胜利小材料奖励 */
    if (this.state.winner === 'home') addMaterialsAll(1)
    /* 挑战赛事结算 */
    const challenge = this.state.challenge
    if (challenge?.mode === 'daily') {
      markDailyDone()
      bumpTotals({ daily: 1 })
      addMaterialsAll(2)
      this.state.players.filter((p) => p.team === 'home').forEach((p) => addXp(p.definitionId, 30))
      extra = ' · 每日挑战完成：全系材料 +2、全队额外 +30 经验'
    } else if (challenge?.mode === 'season' && this.state.winner === 'home') {
      if (challenge.level === seasonProgress() + 1) {
        setSeasonProgress(challenge.level)
        bumpTotals({ seasonClears: 1 })
      }
      addMaterialsAll(2)
      extra = ` · 通关第 ${challenge.level} 关：全系材料 +2，下一关已解锁`
    } else if (challenge?.mode === 'season') {
      extra = ` · 第 ${challenge.level} 关挑战失败，通关可解锁下一关`
    }
    const freshBadges = checkBadges()
    this.state.message = (this.state.winner === 'home' ? '胜利！你掌控了这片球场。' : this.state.winner === 'away' ? '比赛结束，调整战术再战。' : '势均力敌，本场战平。')
      + ` · 全队每人 +${pool} 经验（胜负 ${resultXp} + 进球 ${this.state.homeScore * 15} + 过人 ${dribbles * 5}）、+${resultShards} 碎片${extra}`
    this.log(this.state.message, this.state.winner === 'home' ? 'good' : 'neutral')
    freshBadges.forEach((id) => this.log(`🏅 解锁徽章「${BADGES.find((b) => b.id === id)?.name ?? id}」！`, 'skill'))
    if (freshBadges.length) this.audio.sfx('win')
    if (this.state.winner === 'home') {
      storage.set('wins', storage.get<number>('wins', 0) + 1); this.audio.sfx('win')
    } else this.audio.sfx('lose')
    this.changed()
  }

  update(dt: number) {
    if (this.disposed || this.state.phase !== 'playing') return
    this.fps += ((1 / Math.max(dt, .001)) - this.fps) * .04
    if (this.state.locked && this.state.goalTimer <= 0) return
    this.duelCooldown = Math.max(0, this.duelCooldown - dt)
    if (this.state.goalTimer > 0) {
      this.state.goalTimer -= dt
      if (this.state.goalTimer <= 0) {
        const conceded = this.state.logs[0]?.tone === 'good' ? 'away' : 'home'
        this.resetPositions(conceded); this.state.locked = false
      }
    } else {
      this.state.timeLeft = Math.max(0, this.state.timeLeft - dt * 30)
      if (this.state.timeLeft <= 0) { this.finishMatch(); return }
      this.updateAutoSelect()
      if (this.manualSwitchTimer > 0) this.manualSwitchTimer = Math.max(0, this.manualSwitchTimer - dt)
      this.updateControlled(dt)
      this.updateOneTwo(dt)
      if (this.state.passSelectUid) {
        this.passSelectTimer -= dt
        if (this.passSelectTimer <= 0 || this.state.ball.ownerId !== this.state.selectedId) {
          this.state.passSelectUid = null
          this.oneTwoSelectFor = null
          if (this.duelPassPending) { this.state.message = '传球决断超时，球权未丢'; this.log(this.state.message, 'neutral'); this.duelPassPending = null }
          this.state.locked = false
          this.changed()
        }
      }
      this.updateAI(dt)
      this.updatePlayers(dt)
      this.updateBall(dt)
    }
    this.emitClock += dt
    if (this.emitClock >= .05) { this.emitClock = 0; this.changed() }
  }

  dispatch(command: GameCommand) {
    if (command.type === 'mute') { this.state.muted = this.audio.toggleMute(); this.changed(); return }
    if (command.type === 'levelUp') {
      if (this.state.phase !== 'roster') return
      const entry = entryOf(loadGrowth(), command.id)
      const okBuy = levelUp(command.id)
      this.state.message = okBuy
        ? `${getDefinition(command.id).name} 升到 ${entry.level + 1} 级！五维全面提升`
        : entry.level >= levelCap(entry.star) ? `${getDefinition(command.id).name} 已达当前星级等级上限，先突破` : `升级失败：需要 ${levelCost(entry.level)} 经验 + ${levelMatCost(entry.level)} 份系别材料`
      this.audio.sfx('ui'); this.changed(); return
    }
    if (command.type === 'starUp') {
      if (this.state.phase !== 'roster') return
      const entry = entryOf(loadGrowth(), command.id)
      const okBuy = starUp(command.id)
      this.state.message = okBuy
        ? `${getDefinition(command.id).name} 突破成功，升到 ${entry.star + 1} 星！等级上限与属性加成提升`
        : entry.level < levelCap(entry.star) ? `${getDefinition(command.id).name} 需先升到 ${levelCap(entry.star)} 级满级` : `突破失败：需要 ${starCost(entry.star)} 碎片 + ${starMatCost(entry.star)} 份系别材料`
      this.audio.sfx('ui'); this.changed(); return
    }
    if (command.type === 'unlockPassive2') {
      if (this.state.phase !== 'roster') return
      const definition = getDefinition(command.id)
      if (!definition.passive2) return
      const okBuy = buyPassive2(command.id)
      this.state.message = okBuy ? `${definition.name} 解锁第二被动「${definition.passive2.name}」！` : `解锁失败：需要 ${PASSIVE2_STAR} 星 + ${PASSIVE2_COST} 经验，且每名球员只能解锁一次`
      this.audio.sfx('ui'); this.changed(); return
    }
    if (command.type === 'toggleRoster' && this.state.phase === 'roster') {
      if (command.slot === 'keeper') {
        /* 徐翊峰只能出场一个位置：已入选场上则不能兼任门将 */
        if (this.state.selectedKeeper !== command.id && this.state.selectedOutfield.includes(command.id)) {
          this.state.message = `${getDefinition(command.id).name} 已在场上阵容中，一名球员同一场只能出场一个位置`
          this.audio.sfx('ui'); this.changed(); return
        }
        if (this.state.selectedKeeper !== command.id) this.state.selectedKeeper = command.id
      } else {
        if (!this.state.selectedOutfield.includes(command.id) && this.state.selectedOutfield.length < 4 && this.state.selectedKeeper === command.id) {
          this.state.message = `${getDefinition(command.id).name} 已出任门将，一名球员同一场只能出场一个位置`
          this.audio.sfx('ui'); this.changed(); return
        }
        const selected = this.state.selectedOutfield
        if (selected.includes(command.id)) this.state.selectedOutfield = selected.filter((id) => id !== command.id)
        else if (selected.length < 4) this.state.selectedOutfield = [...selected, command.id]
        else this.state.message = '最多选择 4 名场上球员，点击已选球员可替换。'
      }
      storage.set('selectedSquad', { outfield: this.state.selectedOutfield, keeper: this.state.selectedKeeper })
      this.audio.sfx('ui'); this.changed()
      return
    }
    if (command.type === 'kickoff') {
      this.state.phase = 'roster'; this.state.quickStart = true; this.state.locked = false; this.state.duel = null
      this.state.message = '开球 · 选好 4 名场上球员与 1 名门将后，点击「一键开赛」'
      this.input = { ...emptyInput }; this.changed(); return
    }
    if (command.type === 'start') {
      if (!this.state.quickStart) { this.state.message = '请从主页「开球」进入比赛阵容'; this.changed(); return }
      if (this.state.selectedOutfield.length === 4 && this.state.selectedKeeper) this.setupMatch(this.state.selectedOutfield, this.state.selectedKeeper)
      else { this.state.message = `还需要选择：场上球员 ${this.state.selectedOutfield.length} / 4，门将 1 名`; this.changed() }
      return
    }
    if (command.type === 'challenge') {
      if (command.mode === 'daily') {
        if (dailyDone()) { this.state.message = '今日挑战已完成，明天再来！'; this.changed(); return }
        if (this.state.selectedOutfield.length !== 4 || !this.state.selectedKeeper) { this.state.message = '请先在「开球」里选好 4 名场上球员与 1 名门将'; this.changed(); return }
        this.setupMatch(this.state.selectedOutfield, this.state.selectedKeeper, { mode: 'daily', level: 0 })
        return
      }
      const playable = seasonProgress() + 1
      if (command.level < 1 || command.level > playable) {
        this.state.message = command.level > playable ? `请先通过第 ${playable} 关` : '关卡无效'
        this.changed(); return
      }
      if (this.state.selectedOutfield.length !== 4 || !this.state.selectedKeeper) { this.state.message = '请先在「开球」里选好 4 名场上球员与 1 名门将'; this.changed(); return }
      this.setupMatch(this.state.selectedOutfield, this.state.selectedKeeper, { mode: 'season', level: command.level })
      return
    }
    if (command.type === 'duel') { this.resolveDuel(command.choice); return }
    if (command.type === 'duelCategory') { this.pickDuelCategory(command.category); return }
    if (command.type === 'duelMove') { this.resolveMoveDuel(command.move); return }
    if (command.type === 'pause' && this.state.phase === 'playing' && !this.state.duel && !this.state.locked) {
      this.state.phase = 'paused'; this.input = { ...emptyInput }; this.changed(); return
    }
    if (command.type === 'resume' && this.state.phase === 'paused') { this.state.phase = 'playing'; this.changed(); return }
    if (command.type === 'restart' && this.state.phase !== 'menu') { this.setupMatch(this.state.selectedOutfield, this.state.selectedKeeper, this.state.challenge); return }
    if (command.type === 'roster') { this.state.phase = 'roster'; this.state.quickStart = false; this.state.locked = false; this.state.duel = null; this.duelPassPending = null; this.state.passSelectUid = null; this.input = { ...emptyInput }; this.changed(); return }
    if (command.type === 'switch') { this.switchPlayer(); return }
    if (command.type === 'menu') {
      this.state.phase = 'menu'; this.state.locked = false; this.state.duel = null; this.state.passSelectUid = null; this.duelPassPending = null
      this.input = { ...emptyInput }; this.changed(); return
    }
    if (command.type !== 'input' || this.state.phase !== 'playing' || this.state.duel || this.oneTwo) return
    if (this.state.locked && !this.state.passSelectUid) return
    const player = this.controlled()
    if (!player) return
    const wasDown = this.input[command.action]
    this.input[command.action] = command.down
    if (command.down && !wasDown) {
      if (command.action === 'pass') this.requestPass(player)
      else if (command.action === 'tackle') this.tackle(player)
      else if (command.action === 'skill1') this.useSkill(player, 0)
      else if (command.action === 'skill2') this.useSkill(player, 1)
      else if ((command.action === 'left' || command.action === 'right') && this.state.passSelectUid) this.cyclePassSelect(player, command.action === 'right' ? 1 : -1)
      else if (command.action === 'shoot' && this.state.passSelectUid && this.state.ball.ownerId === player.uid) this.requestPass(player)
      else if (command.action === 'shoot' && this.state.ball.ownerId === player.uid) { this.state.passSelectUid = null; this.state.locked = false; this.shoot(player) }
    }
  }

  verifyCarrierDuel(inOpponentHalf = false) {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing' || this.state.duel) return
    const attacker = this.controlled()
    if (!attacker) return
    this.setBallOwner(attacker, false)
    attacker.x = inOpponentHalf ? 9.8 : 5.6; attacker.y = 4.55
    attacker.vx = 0; attacker.vy = 0; attacker.facingX = 1; attacker.facingY = 0
    const defender = this.state.players.find((p) => p.uid === 'away-wangs')
    if (defender) { defender.x = attacker.x + .25; defender.y = 4.55; defender.vx = 0; defender.vy = 0 }
    this.duelCooldown = 0; this.state.goalTimer = 0; this.state.locked = false
    this.checkDuelCollisions()
  }

  verifyKeeperDuel() {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing' || this.state.duel) return
    const attacker = this.controlled()
    if (!attacker) return
    this.setBallOwner(attacker, false)
    attacker.x = 13.0; attacker.y = 4.55; attacker.vx = 0; attacker.vy = 0; attacker.facingX = 1; attacker.facingY = 0
    const defender = this.state.players.find((p) => p.uid === 'away-wangs')
    if (defender) { defender.x = 13.3; defender.y = 4.55; defender.vx = 0; defender.vy = 0 }
    this.duelCooldown = 0; this.state.goalTimer = 0; this.state.locked = false
    this.checkDuelCollisions()
  }

  verifyKeeperDefenseDuel() {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing' || this.state.duel) return
    const attacker = this.state.players.find((p) => p.uid === 'away-wangs')
    const defender = this.controlled()
    if (!attacker || !defender) return
    this.setBallOwner(attacker, false)
    attacker.x = 1.0; attacker.y = 4.55; attacker.vx = 0; attacker.vy = 0; attacker.facingX = -1; attacker.facingY = 0
    defender.x = 1.35; defender.y = 4.55; defender.vx = 0; defender.vy = 0
    this.duelCooldown = 0; this.state.goalTimer = 0; this.state.locked = false
    this.checkDuelCollisions()
  }

  verifyShotDuel() {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing' || this.state.duel) return
    const shooter = this.state.players.find((p) => p.uid === 'away-wangs')
    if (!shooter) return
    this.setBallOwner(shooter, false)
    shooter.x = 6.1; shooter.y = 4.55; shooter.vx = 0; shooter.vy = 0; shooter.facingX = -1; shooter.facingY = 0
    this.state.players.filter((p) => p.team === 'home').forEach((p, index) => {
      p.x = 1.12 + index * .49; p.y = index === 1 ? 7.43 : 1.67; p.vx = 0; p.vy = 0
    })
    shooter.actionCooldown = 0; shooter.energy = shooter.maxEnergy
    this.duelCooldown = 0; this.state.goalTimer = 0; this.state.locked = false
    this.shotDuelOpen = false
    this.shoot(shooter)
  }

  verifyKeeperControl() {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing') return
    const keeper = this.state.players.find((p) => p.team === 'home' && p.isKeeper)
    if (!keeper) return
    keeper.x = 3.4; keeper.y = 4.55; keeper.vx = 0; keeper.vy = 0
    this.setBallOwner(keeper, true)
  }

  oneTwoDebug() { return this.oneTwo ? { ...this.oneTwo } : null }

  verifyCarrierDefenseDuel() {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing' || this.state.duel) return
    const attacker = this.state.players.find((p) => p.uid === 'away-wangs')
    const defender = this.controlled()
    if (!attacker || !defender) return
    this.setBallOwner(attacker, false)
    attacker.x = 6.1; attacker.y = 4.55; attacker.vx = 0; attacker.vy = 0; attacker.facingX = -1; attacker.facingY = 0
    defender.x = 6.4; defender.y = 4.55; defender.vx = 0; defender.vy = 0
    this.duelCooldown = 0; this.state.goalTimer = 0; this.state.locked = false
    this.checkDuelCollisions()
  }

  verifyFinish(winner: Team) {
    if (!new URLSearchParams(window.location.search).has('verify') || this.state.phase !== 'playing') return
    if (winner === 'home') this.state.homeScore = 3
    else this.state.awayScore = 3
    this.finishMatch()
  }

  dispose() { this.disposed = true; this.audio.dispose() }
}

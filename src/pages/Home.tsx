import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight, BatteryFull, Brain, Check, Crosshair, Dumbbell, Eye, Flag, Gauge, Pause, Play, RotateCcw, Share2, Shield, Shirt,
  Sparkles, Swords, Timer, Trophy, Users, Volume2, VolumeX, Wind, Zap,
} from 'lucide-react'
import { startGame, stopGame, type GameSession } from '@/game/boot'
import { ELEMENT_CLASS_FULL, KEEPER_PLAYERS, OUTFIELD_PLAYERS, elementClassOf, getDefinition } from '@/game/data'
import { createInitialSnapshot } from '@/game/match'
import { BADGES, LEVEL_GROWTH, MATERIAL_NAME, MAX_STAR, PASSIVE2_COST, PASSIVE2_STAR, SEASON_LEVELS, STAR_GROWTH, dailyDone, entryOf, levelCap, levelCost, levelMatCost, loadGrowth, loadInventory, pullRemote, seasonProgress, setGrowthUser, starCost, starMatCost, unlockedBadges } from '@/game/growth'
import { getSessionUser, onAuthChange, signIn, signOut, signUp, type AuthUser } from '@/game/auth'
import type { GrowthEntry } from '@/game/growth'
import { storage } from '@/game/storage'
import type { GameCommand, InputAction, Snapshot } from '@/game/types'

const kindName = { shot: '射门', dribble: '过人', pass: '传球', tackle: '防守', support: '辅助' }
const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`

interface DuelOption { label: string; hint: string; element?: string; disabled?: boolean; command: GameCommand }

function duelOptions(snapshot: Snapshot): DuelOption[] {
  const duel = snapshot.duel
  if (!duel) return []
  const attacker = snapshot.players.find((p) => p.uid === duel.attackerUid)
  const defender = snapshot.players.find((p) => p.uid === duel.defenderUid)
  if (duel.kind === 'shot') return [
    { label: '扑球', hint: '扩大覆盖面积，优先把球挡出', command: { type: 'duel', choice: 'dive' } },
    { label: '接球', hint: '难度更高，成功可直接获得球权', command: { type: 'duel', choice: 'catch' } },
  ]
  if (duel.kind === 'keeperDefense') return [
    { label: '防过人', hint: '降低对方突破成功率', command: { type: 'duel', choice: 'antiDribble' } },
    { label: '防射门', hint: '提前封住起脚线路', command: { type: 'duel', choice: 'antiShot' } },
  ]

  const elementTag = { power: '力', skill: '技', speed: '速' }
  const specialOption = (player: Snapshot['players'][number] | undefined, kind: 'dribble' | 'pass' | 'shot' | 'tackle', move: 'dribble-special' | 'pass-special' | 'shot-special' | 'tackle-special'): DuelOption[] => {
    if (!player) return []
    const skill = getDefinition(player.definitionId).skills.find((s) => s.kind === kind)
    if (!skill) return []
    return [{
      label: skill.name, hint: `球员专技 · ${skill.description}`, element: skill.element ? elementTag[skill.element] : '技',
      disabled: player.energy < skill.cost * 10,
      command: { type: 'duelMove', move },
    }]
  }

  if (duel.kind === 'carrier' || duel.kind === 'keeperAttack') {
    if (duel.stage === 'category') return [
      { label: '过人', hint: '突破面前这名防守者', command: { type: 'duelCategory', category: 'dribble' } },
      { label: '传球', hint: '把球转移给队友（内含二过一）', command: { type: 'duelCategory', category: 'pass' } },
      { label: '射门', hint: '抢在封堵前立即起脚', command: { type: 'duelCategory', category: 'shoot' } },
    ]
    if (duel.attackCategory === 'dribble') return [
      { label: '挑球', hint: '轻巧挑球越过防守', element: elementTag.skill, command: { type: 'duelMove', move: 'dribble-lob' } },
      { label: '人球分过', hint: '速度生吃，成功后高速推进', element: elementTag.speed, command: { type: 'duelMove', move: 'dribble-split' } },
      { label: '内扣', hint: '力量强吃，并撞开防守者', element: elementTag.power, command: { type: 'duelMove', move: 'dribble-cut' } },
      ...specialOption(attacker, 'dribble', 'dribble-special'),
    ]
    if (duel.attackCategory === 'pass') return [
      { label: '直塞', hint: '自动选择最佳接应队友，直接送出', element: elementTag.skill, command: { type: 'duelMove', move: 'pass-auto' } },
      { label: '高传', hint: '力量起高球，越过正面封堵', element: elementTag.power, command: { type: 'duelMove', move: 'pass-lob' } },
      { label: '贴地', hint: '速度贴地球，拦截窗口极短', element: elementTag.speed, command: { type: 'duelMove', move: 'pass-ground' } },
      { label: '穿球', hint: '技巧直塞防线身后', element: elementTag.skill, command: { type: 'duelMove', move: 'pass-through' } },
      ...specialOption(attacker, 'pass', 'pass-special'),
      { label: '二过一', hint: '时间暂停选做球队友，你绕过防守后回接', element: elementTag.skill, command: { type: 'duelMove', move: 'pass-onetwo' } },
    ]
    return [
      { label: '重射', hint: '力量重炮，球速极快', element: elementTag.power, command: { type: 'duelMove', move: 'shot-power' } },
      { label: '急坠球', hint: '技巧弧线，下坠后钻向死角', element: elementTag.skill, command: { type: 'duelMove', move: 'shot-drop' } },
      { label: '急速球', hint: '速度偷袭，出脚即射', element: elementTag.speed, command: { type: 'duelMove', move: 'shot-quick' } },
      ...specialOption(attacker, 'shot', 'shot-special'),
    ]
  }

  // carrierDefense：玩家扮演防守方
  if (duel.stage === 'category') return [
    { label: '争抢', hint: '直接对球逼抢（应对过人）', command: { type: 'duelCategory', category: 'contest' } },
    { label: '防传', hint: '切断传球线路（应对传球）', command: { type: 'duelCategory', category: 'blockpass' } },
  ]
  if (duel.defenseCategory === 'contest') return [
    { label: '铲球', hint: '力量飞铲，正面硬抢', element: elementTag.power, command: { type: 'duelMove', move: 'tackle-power' } },
    { label: '勾球', hint: '技巧勾球破坏球权', element: elementTag.skill, command: { type: 'duelMove', move: 'tackle-skill' } },
    { label: '滑球', hint: '速度滑抢，抢先一步', element: elementTag.speed, command: { type: 'duelMove', move: 'tackle-speed' } },
    ...specialOption(defender, 'tackle', 'tackle-special'),
  ]
  return [
    { label: '封堵', hint: '力量封住传球视线', element: elementTag.power, command: { type: 'duelMove', move: 'block-power' } },
    { label: '卡位', hint: '技巧卡住接球线路', element: elementTag.skill, command: { type: 'duelMove', move: 'block-skill' } },
    { label: '中断', hint: '速度上抢，中途截断', element: elementTag.speed, command: { type: 'duelMove', move: 'block-speed' } },
  ]
}

function GrowthPanel({ player, growth, command }: { player: ReturnType<typeof getDefinition>; growth: Record<string, GrowthEntry>; command: (value: GameCommand) => void }) {
  const entry = entryOf(growth, player.id)
  const cap = levelCap(entry.star)
  const maxed = entry.level >= cap
  const boost = Math.round(entry.level * LEVEL_GROWTH + (entry.star - 1) * STAR_GROWTH)
  const lvCost = levelCost(entry.level)
  const stCost = starCost(entry.star)
  /* 系别与材料：按技巧/力量/速度最高项定系，同系共用一套材料 */
  const cls = elementClassOf(player)
  const matName = MATERIAL_NAME[cls]
  const inv = loadInventory()
  const lvMat = levelMatCost(entry.level)
  const stMat = starMatCost(entry.star)
  const lvMatShort = inv[cls] < lvMat
  const stMatShort = inv[cls] < stMat
  return (
    <div className="growth-panel">
      <div className="growth-head">
        <span className={`class-chip ${cls}`}>{ELEMENT_CLASS_FULL[cls]}</span>
        <span className="growth-stars" title={`${entry.star} 星 · 每星额外 +${STAR_GROWTH}% 全属性`}>
          {Array.from({ length: MAX_STAR }, (_, i) => <i key={i} className={i < entry.star ? 'on' : ''}>★</i>)}
        </span>
        <span className="growth-level">Lv.<b>{entry.level}</b><small>/{cap}</small></span>
        <span className="growth-boost">全属性 <b>+{boost}%</b></span>
      </div>
      <div className="growth-xp-bar" title={`经验 ${entry.xp}`}>
        <span style={{ width: `${Math.min(100, entry.xp / Math.max(1, maxed ? stCost : lvCost) * 100)}%` }} />
      </div>
      <div className="growth-head"><Zap size={12} /> 经验 <b>{entry.xp}</b><small>赛后按胜负 · 进球 · 过人结算</small></div>
      <div className="growth-head"><Sparkles size={12} /> 碎片 <b>{entry.shards}</b><small>赛后按胜负结算 · 用于突破</small></div>
      <div className="growth-head"><Dumbbell size={12} /> {matName} <b>{inv[cls]}</b><small>升级/突破消耗 · 挑战与副本获取</small></div>
      <div className="growth-stats">
        <button className={maxed ? '' : 'grown'} disabled={maxed || entry.xp < lvCost || lvMatShort}
          title={maxed ? `已达 ${entry.star} 星瓶颈，需要突破` : `升到 ${entry.level + 1} 级，全五维 +${LEVEL_GROWTH}%（消耗 ${lvCost} 经验 + ${lvMat} 份${matName}）`}
          onClick={() => command({ type: 'levelUp', id: player.id })}>
          {maxed ? '已达瓶颈' : '升级'} <b>{maxed ? `需突破至 ${entry.star + 1} 星` : `Lv.${entry.level + 1} · ${lvCost} 经验 + ${lvMat} 材料`}</b>
        </button>
        <button className={entry.star >= MAX_STAR ? '' : 'grown'} disabled={entry.star >= MAX_STAR || !maxed || entry.shards < stCost || stMatShort}
          title={entry.star >= MAX_STAR ? '已满星' : maxed ? `突破到 ${entry.star + 1} 星：等级上限 +10，全属性 +${STAR_GROWTH}%（消耗 ${stCost} 碎片 + ${stMat} 份${matName}）` : `需先升到 ${cap} 级瓶颈`}
          onClick={() => command({ type: 'starUp', id: player.id })}>
          {entry.star >= MAX_STAR ? '已满星' : `突破 ★${entry.star + 1}`} <b>{entry.star >= MAX_STAR ? 'MAX' : maxed ? `${stCost} 碎片 + ${stMat} 材料` : `需 Lv.${cap}`}</b>
        </button>
      </div>
      {player.passive2 && (
        <button className={`growth-passive ${entry.passive2 ? 'owned' : ''}`} disabled={entry.passive2 || entry.star < PASSIVE2_STAR || entry.xp < PASSIVE2_COST}
          title={entry.passive2 ? '' : `需要 ${PASSIVE2_STAR} 星 + ${PASSIVE2_COST} 经验`}
          onClick={() => command({ type: 'unlockPassive2', id: player.id })}>
          {entry.passive2 ? `第二被动已解锁 · ${player.passive2.name}` : entry.star < PASSIVE2_STAR ? `第二被动「${player.passive2.name}」· ${PASSIVE2_STAR} 星解锁` : `解锁第二被动「${player.passive2.name}」 · ${PASSIVE2_COST} 经验`}
        </button>
      )}
      {entry.passive2 && player.passive2 && <p className="growth-passive-desc">{player.passive2.name}：{player.passive2.description}</p>}
    </div>
  )
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionRef = useRef<GameSession | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot>(() => createInitialSnapshot())
  const [wins, setWins] = useState(() => storage.get<number>('wins', 0))
  const [, refreshGrowth] = useState(0)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  /* 登录闸：先登录/游客进入，再进主页 */
  const [gate, setGate] = useState<'loading' | 'auth' | 'app'>('loading')

  useEffect(() => {
    /* 启动：恢复登录会话 + 从 Supabase 拉取该账号的成长存档 */
    getSessionUser().then((sessionUser) => {
      setUser(sessionUser)
      setGrowthUser(sessionUser?.uid ?? null)
      setGate(sessionUser ? 'app' : 'auth')
      pullRemote().then((pulled) => { if (pulled) refreshGrowth((n) => n + 1) })
    })
    return onAuthChange((sessionUser) => {
      setUser(sessionUser)
      setGrowthUser(sessionUser?.uid ?? null)
      setGate(sessionUser ? 'app' : 'auth')
      pullRemote().then((pulled) => { if (pulled) refreshGrowth((n) => n + 1) })
    })
  }, [])

  const runAuth = async (mode: 'login' | 'register') => {
    const email = authEmail.trim(), password = authPassword
    if (!email || !password) { setAuthMessage('请输入邮箱和密码'); return }
    if (password.length < 6) { setAuthMessage('密码至少 6 位'); return }
    setAuthMessage('请稍候…')
    const result = mode === 'login' ? await signIn(email, password) : await signUp(email, password)
    if (!result.ok) { setAuthMessage(result.error); return }
    if (result.needsConfirm) { setAuthMessage('注册成功！已发送确认邮件，请到邮箱点击确认后再登录'); return }
    setAuthMessage('')
    setAuthPassword('')
  }
  const runSignOut = async () => { await signOut(); setUser(null); setGrowthUser(null); setAuthMessage('已退出登录') }
  const enterGuest = () => { setGrowthUser(null); setGate('app') }

  useEffect(() => {
    if (gate !== 'app' || !canvasRef.current) return
    sessionRef.current = startGame(canvasRef.current, setSnapshot)
    return () => { stopGame(); sessionRef.current = null }
  }, [gate])

  const command = useCallback((value: GameCommand) => sessionRef.current?.match.dispatch(value), [])
  const input = (action: InputAction, down: boolean) => command({ type: 'input', action, down })
  const actionProps = (action: InputAction) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); input(action, true) },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => { event.preventDefault(); input(action, false) },
    onPointerCancel: () => input(action, false),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  })
  const controlled = snapshot.players.find((p) => p.uid === snapshot.selectedId)
  const controlledDef = controlled ? getDefinition(controlled.definitionId) : null
  const owner = snapshot.players.find((p) => p.uid === snapshot.ball.ownerId)
  const finishGame = () => setWins(storage.get<number>('wins', 0))
  const options = duelOptions(snapshot)
  const growth = useMemo(() => loadGrowth(), [snapshot.revision])
  const [detailId, setDetailId] = useState<string | null>(null)
  const detailPlayer = detailId ? getDefinition(detailId) : null
  const [showSeason, setShowSeason] = useState(false)
  const [showBadges, setShowBadges] = useState(false)
  const seasonCleared = seasonProgress()
  const badgeList = unlockedBadges()
  const dailyFinished = dailyDone()

  /* —— 虚拟摇杆：左下角，八向输入 —— */
  const joystickRef = useRef<HTMLDivElement>(null)
  const joystickKnobRef = useRef<HTMLSpanElement>(null)
  const joystickPointer = useRef<number | null>(null)
  const joystickDir = useRef({ up: false, down: false, left: false, right: false })
  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joystickRef.current
    if (!base) return
    const rect = base.getBoundingClientRect()
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2
    const radius = rect.width / 2 || 1
    let dx = (clientX - cx) / radius, dy = (clientY - cy) / radius
    const mag = Math.hypot(dx, dy)
    if (mag > 1) { dx /= mag; dy /= mag }
    const dead = .3
    const next = { left: dx < -dead, right: dx > dead, up: dy < -dead, down: dy > dead }
    ;(['up', 'down', 'left', 'right'] as const).forEach((key) => {
      if (joystickDir.current[key] !== next[key]) { joystickDir.current[key] = next[key]; input(key, next[key]) }
    })
    if (joystickKnobRef.current) joystickKnobRef.current.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`
  }
  const resetJoystick = () => {
    joystickPointer.current = null
    ;(['up', 'down', 'left', 'right'] as const).forEach((key) => {
      if (joystickDir.current[key]) { joystickDir.current[key] = false; input(key, false) }
    })
    if (joystickKnobRef.current) joystickKnobRef.current.style.transform = 'translate(0px, 0px)'
  }

  if (gate === 'loading') {
    return (
      <div className="app is-menu">
        <div className="noise" />
        <main className="login-page"><p className="login-loading">正在载入…</p></main>
      </div>
    )
  }
  if (gate === 'auth') {
    return (
      <div className="app is-menu">
        <div className="noise" />
        <main className="login-page">
          <section className="login-hero">
            <p className="eyebrow"><span /> SEASON 01 · DYNAMIC FOOTBALL</p>
            <h1>无限突破<em>1</em><br />成长之路</h1>
            <p className="menu-sub">镜头始终追随足球的 2D 实时足球。登录后成长进度自动同步云端，换设备不丢档。</p>
          </section>
          <section className="login-panel">
            <h3><Users /> 登录 · 云存档</h3>
            <input className="auth-email" type="email" placeholder="邮箱" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} />
            <input className="auth-password" type="password" placeholder="密码（至少 6 位）" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') runAuth('login') }} />
            <div className="auth-actions">
              <button className="primary-button" onClick={() => runAuth('login')}>登录</button>
              <button className="secondary-button" onClick={() => runAuth('register')}>注册</button>
            </div>
            {authMessage && <p className="auth-message">{authMessage}</p>}
            <button className="text-button guest-enter" onClick={enterGuest}>以游客身份进入（仅本机存档）</button>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className={`app ${snapshot.phase === 'menu' ? 'is-menu' : snapshot.phase === 'roster' ? 'is-roster' : 'is-match'}`}>
      <div className="noise" />
      <header className="topbar">
        <button className="brand" onClick={() => snapshot.phase !== 'roster' && command({ type: 'roster' })} aria-label="返回球员图鉴">
          <span className="brand-mark"><span>G</span></span>
          <span><b>无限突破1·成长之路</b><small>INFINITE BREAKTHROUGH · GROWTH</small></span>
        </button>
        {(snapshot.phase === 'playing' || snapshot.phase === 'paused' || snapshot.phase === 'gameover') && (
          <div className="scoreboard">
            <div className="score-team home"><span>你的球队</span><b>{snapshot.homeScore}</b></div>
            <div className="score-center"><span>TIME</span><strong>{formatTime(snapshot.timeLeft)}</strong></div>
            <div className="score-team away"><b>{snapshot.awayScore}</b><span>赤潮竞技</span></div>
          </div>
        )}
        <div className="top-actions">
          {(snapshot.phase === 'roster' || snapshot.phase === 'menu') && <span className="win-record"><Trophy size={14} /> 本地胜场 <b>{wins}</b></span>}
          {user && <span className="user-chip" title="成长存档同步到此账号">{user.email}</span>}
          {user && <button className="icon-button" onClick={runSignOut} title="退出登录"><Users /></button>}
          <button className="icon-button" onClick={() => command({ type: 'mute' })} title="静音 (M)">{snapshot.muted ? <VolumeX /> : <Volume2 />}</button>
          {(snapshot.phase === 'playing' || snapshot.phase === 'paused' || snapshot.phase === 'gameover') && !snapshot.duel && <button className="icon-button" onClick={() => command({ type: 'pause' })} title="暂停 (Esc)"><Pause /></button>}
        </div>
      </header>

      {snapshot.phase === 'menu' && (
        <main className="menu-page">
          <section className="menu-hero">
            <p className="eyebrow"><span /> SEASON 01 · DYNAMIC FOOTBALL</p>
            <h1>无限突破<em>1</em><br />成长之路</h1>
            <p className="menu-sub">镜头始终追随足球的 2D 实时足球：流畅跑动、传控、抢断，碰撞瞬间时间凝固，由你做出过人、传球、射门或扑救的临场决断。</p>
            <div className="menu-actions">
              <button className="primary-button" onClick={() => command({ type: 'kickoff' })}><Play />开球</button>
              <button className="secondary-button" onClick={() => command({ type: 'roster' })}><Users />球员</button>
            </div>
            <div className="menu-challenges">
              <button className="challenge-button" disabled={dailyFinished} title={dailyFinished ? '明天再来' : '对手属性 +15%，完成得全系材料 +2、全队 +30 经验'} onClick={() => command({ type: 'challenge', mode: 'daily', level: 0 })}>
                <Zap />{dailyFinished ? '每日挑战 · 今日已完成' : '每日挑战'}
              </button>
              <button className="challenge-button" title="10 关递进挑战，通关解锁下一关" onClick={() => setShowSeason(true)}>
                <Flag />赛季闯关 {seasonCleared >= SEASON_LEVELS ? '· 已封神' : `· 第 ${seasonCleared + 1} 关`}
              </button>
              <button className="challenge-button" title="查看全部成就徽章" onClick={() => setShowBadges(true)}>
                <Trophy />徽章墙 {badgeList.length}/{BADGES.length}
              </button>
            </div>
            <div className="rule-chips">
              <span><Timer />90 分钟</span><span><Users />4 对 4 + 门将</span><span><Zap />动态跟球视角</span><span><Swords />碰撞临场决断</span>
            </div>
          </section>
          <section className="menu-panel" aria-label="操作说明">
            <h3><Flag /> 操作一览</h3>
            <div className="menu-keys">
              <div><kbd>WASD</kbd><span>移动</span></div>
              <div><kbd>SHIFT</kbd><span>冲刺</span></div>
              <div><kbd>Enter</kbd><span>选择目标传球</span></div>
              <div><kbd>F</kbd><span>射门（短按）</span></div>
              <div><kbd>Q / E</kbd><span>专属技能</span></div>
              <div><kbd>TAB</kbd><span>换人（含门将）</span></div>
              <div><kbd>ESC</kbd><span>暂停</span></div>
              <div><kbd>M</kbd><span>静音</span></div>
            </div>
            <p className="menu-tip">从主页点「开球」进入阵容；选好 4 名球员与 1 名门将后，点击「一键开赛」。</p>
          </section>
        </main>
      )}

      {snapshot.phase === 'roster' && (
        <main className="roster-page">
          <section className="roster-heading">
            <div><p className="eyebrow"><span /> SEASON 01 · DYNAMIC FOOTBALL</p><h1>先认识你的<br /><em>决胜球员。</em></h1></div>
            <div className="roster-intro">
              <p>{snapshot.quickStart ? <>镜头跟随足球持续移动，碰撞瞬间进入临场决断。<br />从 9 名场上球员中挑选 4 人，再任命 1 名门将。</> : <>点击任意球员卡片，进入专属界面查看属性、技能与养成。<br />想踢比赛？回主页点「开球」选好阵容即可开赛。</>}</p>
              <div className="rule-chips"><span><Timer />90 分钟</span><span><Users />4 对 4 + 门将</span><span><Zap />动态视角</span></div>
            </div>
          </section>
          <section className="player-grid" aria-label="球员图鉴">
            {OUTFIELD_PLAYERS.map((player) => {
              const picked = snapshot.selectedOutfield.includes(player.id)
              const order = snapshot.selectedOutfield.indexOf(player.id)
              return (
                <article key={player.id} className={`player-card ${picked ? 'picked' : ''}`}>
                  {snapshot.quickStart ? (
                    <button className="card-select" disabled={snapshot.selectedKeeper === player.id} title={snapshot.selectedKeeper === player.id ? '该球员已出任门将，同一场只能出场一个位置' : undefined} onClick={() => command({ type: 'toggleRoster', id: player.id, slot: 'outfield' })}>{picked ? <><Check />首发 {order + 1}</> : snapshot.selectedKeeper === player.id ? <><span />门将任命中</> : <><span />加入阵容</>}</button>
                  ) : (
                    <button className="card-select detail" onClick={() => setDetailId(player.id)}><span /><Eye />查看详情</button>
                  )}
                  <div className="card-visual">
                    <div><span className="role-number">#{player.number}</span><p>{player.roleEn}</p><h2>{player.name}</h2><span className="role-name">{player.role}</span><span className={`class-chip ${elementClassOf(player)}`}>{ELEMENT_CLASS_FULL[elementClassOf(player)]}</span></div>
                    <span className="jersey-number" aria-hidden="true">{String(player.number).padStart(2, '0')}</span>
                  </div>
                  <p className="motto">“{player.motto}”</p>
                  <div className="stats-list five">
                    <div className="stat-row"><span className="stat-label"><Crosshair />射门</span><span className="stat-track"><span style={{ width: `${player.stats.shoot / 12}%` }} /></span><strong>{player.stats.shoot}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Wind />盘带</span><span className="stat-track"><span style={{ width: `${player.stats.dribble / 12}%` }} /></span><strong>{player.stats.dribble}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Share2 />传球</span><span className="stat-track"><span style={{ width: `${player.stats.pass / 12}%` }} /></span><strong>{player.stats.pass}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Shield />防守</span><span className="stat-track"><span style={{ width: `${player.stats.defense / 12}%` }} /></span><strong>{player.stats.defense}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Swords />抢断</span><span className="stat-track"><span style={{ width: `${player.stats.steal / 12}%` }} /></span><strong>{player.stats.steal}</strong></div>
                    <div className="stat-row"><span className="stat-label"><BatteryFull />体能</span><span className="stat-track"><span style={{ width: `${player.stats.stamina / 12}%` }} /></span><strong>{player.stats.stamina}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Gauge />速度</span><span className="stat-track"><span style={{ width: `${player.stats.speed / 12}%` }} /></span><strong>{player.stats.speed}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Dumbbell />力量</span><span className="stat-track"><span style={{ width: `${player.stats.power / 12}%` }} /></span><strong>{player.stats.power}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Brain />技巧</span><span className="stat-track"><span style={{ width: `${player.stats.technique / 12}%` }} /></span><strong>{player.stats.technique}</strong></div>
                  </div>
                  <div className="skill-list">
                    {player.skills.map((skill, index) => <div className="skill-row" key={skill.id}>
                      <span className={`skill-kind ${skill.kind}`}>{kindName[skill.kind]}{skill.element ? `·${{ power: '力', skill: '技', speed: '速' }[skill.element]}` : ''}</span>
                      <div><b>{skill.name}<i>{index === 0 ? 'Q' : 'E'} · <Zap />{skill.cost * 10}</i></b><p>{skill.description}</p></div>
                    </div>)}
                  </div>
                  <div className="passive"><Sparkles /><div><b>被动 · {player.passive.name}</b><p>{player.passive.description}</p></div></div>
                </article>
              )
            })}
          </section>
          <section className="keeper-section" aria-label="门将选择">
            <h3 className="keeper-title"><Shirt /> {snapshot.quickStart ? '任命门将 · 三选一' : '门将图鉴'}</h3>
            <div className="keeper-grid">
              {KEEPER_PLAYERS.map((player) => {
                const picked = snapshot.selectedKeeper === player.id
                return (
                  <article key={player.id} className={`player-card keeper-card ${picked ? 'picked' : ''}`}>
                    {snapshot.quickStart ? (
                      <button className="card-select" disabled={snapshot.selectedOutfield.includes(player.id)} title={snapshot.selectedOutfield.includes(player.id) ? '该球员已在场上阵容中，同一场只能出场一个位置' : undefined} onClick={() => command({ type: 'toggleRoster', id: player.id, slot: 'keeper' })}>{picked ? <><Check />首发门将</> : snapshot.selectedOutfield.includes(player.id) ? <><span />场上出场中</> : <><span />任命门将</>}</button>
                    ) : (
                      <button className="card-select detail" onClick={() => setDetailId(player.id)}><span /><Eye />查看详情</button>
                    )}
                    <div className="card-visual">
                      <div><span className="role-number">#{player.number}</span><p>{player.roleEn}</p><h2>{player.name}</h2><span className="role-name">{player.role}</span><span className={`class-chip ${elementClassOf(player)}`}>{ELEMENT_CLASS_FULL[elementClassOf(player)]}</span></div>
                      <span className="jersey-number" aria-hidden="true">{String(player.number).padStart(2, '0')}</span>
                    </div>
                    <p className="motto">“{player.motto}”</p>
                    <div className="stats-list five">
                      <div className="stat-row"><span className="stat-label"><Shield />防守</span><span className="stat-track"><span style={{ width: `${player.stats.defense / 12}%` }} /></span><strong>{player.stats.defense}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Swords />抢断</span><span className="stat-track"><span style={{ width: `${player.stats.steal / 12}%` }} /></span><strong>{player.stats.steal}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Share2 />传球</span><span className="stat-track"><span style={{ width: `${player.stats.pass / 12}%` }} /></span><strong>{player.stats.pass}</strong></div>
                      <div className="stat-row"><span className="stat-label"><BatteryFull />体能</span><span className="stat-track"><span style={{ width: `${player.stats.stamina / 12}%` }} /></span><strong>{player.stats.stamina}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Gauge />速度</span><span className="stat-track"><span style={{ width: `${player.stats.speed / 12}%` }} /></span><strong>{player.stats.speed}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Dumbbell />力量</span><span className="stat-track"><span style={{ width: `${player.stats.power / 12}%` }} /></span><strong>{player.stats.power}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Brain />技巧</span><span className="stat-track"><span style={{ width: `${player.stats.technique / 12}%` }} /></span><strong>{player.stats.technique}</strong></div>
                    </div>
                    <div className="skill-list">
                      {player.skills.map((skill, index) => <div className="skill-row" key={skill.id}>
                        <span className={`skill-kind ${skill.kind}`}>{kindName[skill.kind]}{skill.element ? `·${{ power: '力', skill: '技', speed: '速' }[skill.element]}` : ''}</span>
                        <div><b>{skill.name}<i>{index === 0 ? 'Q' : 'E'} · <Zap />{skill.cost * 10}</i></b><p>{skill.description}</p></div>
                      </div>)}
                    </div>
                    <div className="passive"><Sparkles /><div><b>被动 · {player.passive.name}</b><p>{player.passive.description}</p></div></div>
                    {player.keeperPassive && <div className="passive keeper-passive"><Sparkles /><div><b>门将被动 · {player.keeperPassive.name}</b><p>{player.keeperPassive.description}</p></div></div>}
                  </article>
                )
              })}
            </div>
          </section>
          <div className="selection-spacer" />
          {snapshot.quickStart && (
          <section className="start-dock">
            <div className="selected-faces">
              {snapshot.selectedOutfield.map((id, index) => <div key={id}><span>0{index + 1}</span><strong className="jersey-mini">#{getDefinition(id).number}</strong><b>{getDefinition(id).name}</b></div>)}
              {Array.from({ length: 4 - snapshot.selectedOutfield.length }, (_, i) => <div className="empty-face" key={i}><Shirt /><b>待选择</b></div>)}
              <div><span>GK</span><strong className="jersey-mini">#{getDefinition(snapshot.selectedKeeper).number}</strong><b>{getDefinition(snapshot.selectedKeeper).name}</b></div>
            </div>
            <div className="start-copy"><span>DYNAMIC REAL-TIME MATCH</span><b>首发阵容 {snapshot.selectedOutfield.length} / 4 · 门将 1 / 1</b><small>{snapshot.message}</small></div>
            <button className="primary-button" disabled={snapshot.selectedOutfield.length !== 4 || !snapshot.selectedKeeper} onClick={() => command({ type: 'start' })}>一键开赛 <ArrowRight /></button>
          </section>
          )}
          {!snapshot.quickStart && (
          <section className="start-dock hint-dock">
            <div className="start-copy"><span>PLAYER COLLECTION</span><b>球员图鉴 · 点击卡片进入专属养成界面</b><small>比赛入口：主页 → 开球</small></div>
            <button className="secondary-button" onClick={() => command({ type: 'menu' })}>返回主页</button>
          </section>
          )}
        </main>
      )}

      <main className="match-page">
        <section className="pitch-column">
          <div className="pitch-shell">
            <canvas id="game-canvas" ref={canvasRef} className="game-canvas" />
            {(snapshot.phase === 'playing' || snapshot.phase === 'paused' || snapshot.phase === 'gameover') && <>
              <div className="live-message">{snapshot.message}</div>
              {controlled && controlledDef && <div className="player-hud">
                <div className="hud-player-line"><span className="hud-number">#{controlledDef.number}</span><b>{controlledDef.name}</b><small>{controlledDef.role}</small><button onClick={() => command({ type: 'switch' })}>TAB 换人</button></div>
                <div className="energy-track"><span style={{ width: `${controlled.energy / controlled.maxEnergy * 100}%` }} /></div>
                <div className="hud-skills">
                  {controlledDef.skills.map((skill, index) => {
                    const cooldown = controlled.skillCooldowns[index]
                    const disabled = cooldown > 0 || controlled.energy < skill.cost * 10
                    return <button key={skill.id} disabled={disabled} {...actionProps(index === 0 ? 'skill1' : 'skill2')}>
                      <kbd>{index === 0 ? 'Q' : 'E'}</kbd><span>{skill.name}</span><small>{cooldown > 0 ? `${cooldown.toFixed(1)}s` : `体能 ${skill.cost * 10}`}</small>
                    </button>
                  })}
                </div>
              </div>}
              <div className="control-hint"><span><kbd>WASD</kbd> 移动</span><span><kbd>SHIFT</kbd> 冲刺</span><span><kbd>Enter</kbd> 选择目标传球</span><span><kbd>F</kbd> 射门</span><span><kbd>Q/E</kbd> 技能</span><span><kbd>TAB</kbd> 换人</span></div>
              <div className="realtime-actions">
                <button {...actionProps('pass')}><kbd>⏎</kbd><span>传球</span></button>
                <button {...actionProps('skill1')}><kbd>Q</kbd><span>{controlledDef?.skills[0]?.name ?? '技能一'}</span></button>
                <button {...actionProps('skill2')}><kbd>E</kbd><span>{controlledDef?.skills[1]?.name ?? '技能二'}</span></button>
                <button className="sprint-action" {...actionProps('sprint')}><kbd>SHIFT</kbd><span>冲刺</span></button>
                <button className="shoot-action" {...actionProps('shoot')}><kbd>F</kbd><span>射门</span></button>
              </div>
              <div className="move-pad joystick" ref={joystickRef}
                onPointerDown={(event) => { event.preventDefault(); joystickPointer.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); updateJoystick(event.clientX, event.clientY) }}
                onPointerMove={(event) => { if (joystickPointer.current === event.pointerId) updateJoystick(event.clientX, event.clientY) }}
                onPointerUp={(event) => { if (joystickPointer.current === event.pointerId) resetJoystick() }}
                onPointerCancel={resetJoystick}
                onContextMenu={(event) => event.preventDefault()}>
                <span className="joystick-knob" ref={joystickKnobRef} />
                <span className="joystick-label">移动</span>
              </div>
              {owner?.uid === controlled?.uid && <span className="possession-label">控球中</span>}
            </>}
          </div>
        </section>
      </main>

      {snapshot.duel && <div className="modal-backdrop duel-backdrop"><section className="game-modal duel-modal">
        <span className="modal-icon"><Swords /></span>
        <p className="eyebrow">TIME FROZEN · 临场决断</p><h2>{snapshot.duel.title}</h2><p>{snapshot.duel.detail}</p>
        {snapshot.duel.reveal?.category && <p className="reveal-line"><Eye /> 看破大项：对方选择了「{snapshot.duel.reveal.category}」{snapshot.duel.reveal.move ? ` · 完全看破：将使用 ${snapshot.duel.reveal.move}` : ' · 小项未知'}</p>}
        <div className="duel-actions">
          {options.map((option) => <button key={option.label} disabled={option.disabled} onClick={() => command(option.command)}>
            <b>{option.label}{option.element && <i className="element-tag">{option.element}</i>}</b><small>{option.hint}</small>
          </button>)}
        </div>
      </section></div>}
      {snapshot.phase === 'paused' && !snapshot.duel && <div className="modal-backdrop"><section className="game-modal pause-modal">
        <span className="modal-icon"><Pause /></span><p className="eyebrow">MATCH PAUSED</p><h2>比赛暂停</h2><p>动态镜头与所有球员已暂停。</p>
        <button className="primary-button" onClick={() => command({ type: 'resume' })}><Play />继续比赛</button>
        <button className="secondary-button" onClick={() => command({ type: 'restart' })}><RotateCcw />重新开赛</button>
        <button className="text-button" onClick={() => command({ type: 'roster' })}>返回球员图鉴</button>
        <button className="text-button" onClick={() => command({ type: 'menu' })}>返回主页</button>
      </section></div>}
      {snapshot.phase === 'gameover' && <div className="modal-backdrop"><section className={`game-modal result-modal ${snapshot.winner === 'home' ? 'victory' : ''}`}>
        <span className="modal-icon">{snapshot.winner === 'home' ? <Trophy /> : snapshot.winner === 'draw' ? <Shield /> : <Flag />}</span>
        <p className="eyebrow">FULL TIME · 比赛结束</p><h2>{snapshot.winner === 'home' ? '绿茵主宰' : snapshot.winner === 'draw' ? '难分高下' : '虽败犹荣'}</h2>
        <div className="final-score"><span>你的球队</span><b>{snapshot.homeScore}<i>:</i>{snapshot.awayScore}</b><span>赤潮竞技</span></div><p>{snapshot.message}</p>
        <button className="primary-button" onClick={() => { command({ type: 'restart' }); finishGame() }}><RotateCcw />再战一场</button>
        <button className="secondary-button" onClick={() => { command({ type: 'kickoff' }); finishGame() }}><Users />调整阵容</button>
        <button className="text-button" onClick={() => { command({ type: 'menu' }); finishGame() }}>返回主页</button>
      </section></div>}

      {detailPlayer && (
        <div className="modal-backdrop" onClick={() => setDetailId(null)}>
          <section className="game-modal player-detail" onClick={(event) => event.stopPropagation()}>
            <div className="detail-head">
              <div>
                <p className="eyebrow"><span /> PLAYER FILE · #{detailPlayer.number}</p>
                <h2>{detailPlayer.name}</h2>
                <p className="detail-role">{detailPlayer.role} · {detailPlayer.roleEn} · <span className={`class-chip ${elementClassOf(detailPlayer)}`}>{ELEMENT_CLASS_FULL[elementClassOf(detailPlayer)]}</span></p>
              </div>
              <button className="icon-button" onClick={() => setDetailId(null)} aria-label="关闭">✕</button>
            </div>
            <p className="motto">“{detailPlayer.motto}”</p>
            <div className="stats-list five detail-stats">
              {([
                ['shoot', '射门', <Crosshair key="s" />], ['dribble', '盘带', <Wind key="d" />], ['pass', '传球', <Share2 key="p" />],
                ['defense', '防守', <Shield key="f" />], ['steal', '抢断', <Swords key="t" />], ['stamina', '体能', <BatteryFull key="e" />],
                ['speed', '速度', <Gauge key="sp" />], ['power', '力量', <Dumbbell key="po" />], ['technique', '技巧', <Brain key="te" />],
              ] as const).map(([key, label, icon]) => (
                <div className="stat-row" key={key}><span className="stat-label">{icon}{label}</span><span className="stat-track"><span style={{ width: `${detailPlayer.stats[key] / 12}%` }} /></span><strong>{detailPlayer.stats[key]}</strong></div>
              ))}
            </div>
            <div className="skill-list">
              {detailPlayer.skills.map((skill, index) => <div className="skill-row" key={skill.id}>
                <span className={`skill-kind ${skill.kind}`}>{kindName[skill.kind]}{skill.element ? `·${{ power: '力', skill: '技', speed: '速' }[skill.element]}` : ''}</span>
                <div><b>{skill.name}<i>{index === 0 ? 'Q' : 'E'} · <Zap />{skill.cost * 10}</i></b><p>{skill.description}</p></div>
              </div>)}
            </div>
            <div className="passive"><Sparkles /><div><b>被动 · {detailPlayer.passive.name}</b><p>{detailPlayer.passive.description}</p></div></div>
            {detailPlayer.keeperPassive && <div className="passive keeper-passive"><Sparkles /><div><b>门将被动 · {detailPlayer.keeperPassive.name}</b><p>{detailPlayer.keeperPassive.description}</p></div></div>}
            <GrowthPanel player={detailPlayer} growth={growth} command={command} />
          </section>
        </div>
      )}

      {showSeason && (
        <div className="modal-backdrop" onClick={() => setShowSeason(false)}>
          <section className="game-modal season-modal" onClick={(event) => event.stopPropagation()}>
            <div className="detail-head">
              <div>
                <p className="eyebrow"><span /> SEASON MODE</p>
                <h2>赛季闯关</h2>
                <p className="detail-role">10 关递进挑战 · 每关对手属性 +7% · 通关得全系材料并解锁下一关</p>
              </div>
              <button className="icon-button" onClick={() => setShowSeason(false)} aria-label="关闭">✕</button>
            </div>
            <div className="season-grid">
              {Array.from({ length: SEASON_LEVELS }, (_, i) => i + 1).map((level) => {
                const cleared = level <= seasonCleared
                const playable = level === seasonCleared + 1
                return (
                  <button key={level} className={`season-level ${cleared ? 'cleared' : playable ? 'playable' : 'locked'}`} disabled={!cleared && !playable}
                    title={cleared ? '重新挑战本关' : playable ? `敌方属性 +${level * 7}%` : '先通过前一关'}
                    onClick={() => { setShowSeason(false); command({ type: 'challenge', mode: 'season', level }) }}>
                    <b>第 {level} 关</b>
                    <small>{cleared ? '✓ 已通关 · 可重玩' : playable ? `挑战 · 敌方 +${level * 7}%` : '🔒 未解锁'}</small>
                  </button>
                )
              })}
            </div>
            <p className="season-hint">需先在「开球」中选好 4 名场上球员与 1 名门将；比赛沿用你的当前阵容与养成数值。</p>
          </section>
        </div>
      )}

      {showBadges && (
        <div className="modal-backdrop" onClick={() => setShowBadges(false)}>
          <section className="game-modal badge-modal" onClick={(event) => event.stopPropagation()}>
            <div className="detail-head">
              <div>
                <p className="eyebrow"><span /> ACHIEVEMENTS</p>
                <h2>徽章墙</h2>
                <p className="detail-role">已解锁 {badgeList.length} / {BADGES.length} · 徽章随比赛、挑战与养成进度自动点亮</p>
              </div>
              <button className="icon-button" onClick={() => setShowBadges(false)} aria-label="关闭">✕</button>
            </div>
            <div className="badge-grid">
              {BADGES.map((badge) => {
                const got = badgeList.includes(badge.id)
                return (
                  <div key={badge.id} className={`badge ${got ? 'on' : ''}`}>
                    <Trophy />
                    <b>{badge.name}</b>
                    <small>{badge.description}</small>
                  </div>
                )
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

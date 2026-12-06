import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRight, BatteryFull, Check, Crosshair, Flag, Gauge, Pause, Play, RotateCcw, Share2, Shield, Shirt,
  Sparkles, Swords, Timer, Trophy, Users, Volume2, VolumeX, Wind, Zap,
} from 'lucide-react'
import { startGame, stopGame, type GameSession } from '@/game/boot'
import { KEEPER_PLAYERS, OUTFIELD_PLAYERS, getDefinition } from '@/game/data'
import { createInitialSnapshot } from '@/game/match'
import { storage } from '@/game/storage'
import type { DuelChoice, GameCommand, InputAction, Snapshot } from '@/game/types'

const kindName = { shot: '射门', dribble: '过人', pass: '传球', tackle: '防守', support: '辅助' }
const formatTime = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`

interface DuelOption { choice: DuelChoice; label: string; hint: string }

function duelOptions(snapshot: Snapshot): DuelOption[] {
  const duel = snapshot.duel
  if (!duel) return []
  const attacker = snapshot.players.find((p) => p.uid === duel.attackerUid)
  const inOpponentHalf = attacker ? attacker.team === 'home' ? attacker.x > 7 : attacker.x < 7 : true
  if (duel.kind === 'shot') return [
    { choice: 'dive', label: '扑球', hint: '扩大覆盖面积，优先把球挡出' },
    { choice: 'catch', label: '接球', hint: '难度更高，成功可直接获得球权' },
  ]
  if (duel.kind === 'keeperDefense' || duel.kind === 'carrierDefense') return [
    { choice: 'antiDribble', label: '防过人', hint: '降低对方突破成功率' },
    { choice: 'antiShot', label: '防射门', hint: '提前封住起脚线路' },
  ]
  if (duel.kind === 'keeperAttack') return [
    { choice: 'dribble', label: '过人', hint: '晃过出击门将' },
    { choice: 'oneTwo', label: '二过一', hint: '选择队友做球，绕过门将后回接' },
    { choice: 'shoot', label: '射门', hint: '抢在门将封堵前起脚' },
  ]
  return [
    { choice: 'dribble', label: '过人', hint: '以盘带对抗抢断' },
    { choice: 'oneTwo', label: '二过一', hint: '时间暂停选择做球队友，你自动绕过防守后回接' },
    { choice: 'pass', label: '传球', hint: '立即交给位置更好的队友' },
    inOpponentHalf
      ? { choice: 'shoot', label: '射门', hint: '立即完成一次打门' }
      : { choice: 'clear', label: '解围', hint: '大脚踢向对方半场' },
  ]
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionRef = useRef<GameSession | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot>(() => createInitialSnapshot())
  const [wins, setWins] = useState(() => storage.get<number>('wins', 0))

  useEffect(() => {
    if (!canvasRef.current) return
    sessionRef.current = startGame(canvasRef.current, setSnapshot)
    return () => { stopGame(); sessionRef.current = null }
  }, [])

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
              <button className="primary-button" onClick={() => command({ type: 'start' })}><Play />快速开赛</button>
              <button className="secondary-button" onClick={() => command({ type: 'roster' })}><Users />组建阵容</button>
            </div>
            <div className="rule-chips">
              <span><Timer />90 秒</span><span><Users />4 对 4 + 门将</span><span><Zap />动态跟球视角</span><span><Swords />碰撞临场决断</span>
            </div>
          </section>
          <section className="menu-panel" aria-label="操作说明">
            <h3><Flag /> 操作一览</h3>
            <div className="menu-keys">
              <div><kbd>WASD</kbd><span>移动</span></div>
              <div><kbd>SHIFT</kbd><span>冲刺</span></div>
              <div><kbd>F</kbd><span>选择目标传球</span></div>
              <div><kbd>R</kbd><span>射门（短按）</span></div>
              <div><kbd>Q / E</kbd><span>专属技能</span></div>
              <div><kbd>TAB</kbd><span>换人（含门将）</span></div>
              <div><kbd>ESC</kbd><span>暂停</span></div>
              <div><kbd>M</kbd><span>静音</span></div>
            </div>
            <p className="menu-tip">从主页按 <kbd>Space</kbd> 可直接进入阵容；选好 4 名球员与 1 名门将后，<kbd>Space</kbd> 一键开赛。</p>
          </section>
        </main>
      )}

      {snapshot.phase === 'roster' && (
        <main className="roster-page">
          <section className="roster-heading">
            <div><p className="eyebrow"><span /> SEASON 01 · DYNAMIC FOOTBALL</p><h1>先认识你的<br /><em>决胜球员。</em></h1></div>
            <div className="roster-intro">
              <p>镜头跟随足球持续移动，碰撞瞬间进入临场决断。<br />从 8 名场上球员中挑选 4 人，再任命 1 名门将。</p>
              <div className="rule-chips"><span><Timer />90 秒</span><span><Users />4 对 4 + 门将</span><span><Zap />动态视角</span></div>
            </div>
          </section>
          <section className="player-grid" aria-label="球员图鉴">
            {OUTFIELD_PLAYERS.map((player) => {
              const picked = snapshot.selectedOutfield.includes(player.id)
              const order = snapshot.selectedOutfield.indexOf(player.id)
              return (
                <article key={player.id} className={`player-card ${picked ? 'picked' : ''}`}>
                  <button className="card-select" onClick={() => command({ type: 'toggleRoster', id: player.id, slot: 'outfield' })}>{picked ? <><Check />首发 {order + 1}</> : <><span />加入阵容</>}</button>
                  <div className="card-visual">
                    <div><span className="role-number">#{player.number}</span><p>{player.roleEn}</p><h2>{player.name}</h2><span className="role-name">{player.role}</span></div>
                    <span className="jersey-number" aria-hidden="true">{String(player.number).padStart(2, '0')}</span>
                  </div>
                  <p className="motto">“{player.motto}”</p>
                  <div className="stats-list five">
                    <div className="stat-row"><span className="stat-label"><Crosshair />射门</span><span className="stat-track"><span style={{ width: `${player.stats.shoot}%` }} /></span><strong>{player.stats.shoot}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Wind />盘带</span><span className="stat-track"><span style={{ width: `${player.stats.dribble}%` }} /></span><strong>{player.stats.dribble}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Share2 />传球</span><span className="stat-track"><span style={{ width: `${player.stats.pass}%` }} /></span><strong>{player.stats.pass}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Shield />防守</span><span className="stat-track"><span style={{ width: `${player.stats.defense}%` }} /></span><strong>{player.stats.defense}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Swords />抢断</span><span className="stat-track"><span style={{ width: `${player.stats.steal}%` }} /></span><strong>{player.stats.steal}</strong></div>
                    <div className="stat-row"><span className="stat-label"><BatteryFull />体能</span><span className="stat-track"><span style={{ width: `${player.stats.stamina}%` }} /></span><strong>{player.stats.stamina}</strong></div>
                    <div className="stat-row"><span className="stat-label"><Gauge />速度</span><span className="stat-track"><span style={{ width: `${player.stats.speed}%` }} /></span><strong>{player.stats.speed}</strong></div>
                  </div>
                  <div className="skill-list">
                    {player.skills.map((skill, index) => <div className="skill-row" key={skill.id}>
                      <span className={`skill-kind ${skill.kind}`}>{kindName[skill.kind]}</span>
                      <div><b>{skill.name}<i>{index === 0 ? 'Q' : 'E'} · <Zap />{skill.cost * 10}</i></b><p>{skill.description}</p></div>
                    </div>)}
                  </div>
                  <div className="passive"><Sparkles /><div><b>被动 · {player.passive.name}</b><p>{player.passive.description}</p></div></div>
                </article>
              )
            })}
          </section>
          <section className="keeper-section" aria-label="门将选择">
            <h3 className="keeper-title"><Shirt /> 任命门将 · 二选一</h3>
            <div className="keeper-grid">
              {KEEPER_PLAYERS.map((player) => {
                const picked = snapshot.selectedKeeper === player.id
                return (
                  <article key={player.id} className={`player-card keeper-card ${picked ? 'picked' : ''}`}>
                    <button className="card-select" onClick={() => command({ type: 'toggleRoster', id: player.id, slot: 'keeper' })}>{picked ? <><Check />首发门将</> : <><span />任命门将</>}</button>
                    <div className="card-visual">
                      <div><span className="role-number">#{player.number}</span><p>{player.roleEn}</p><h2>{player.name}</h2><span className="role-name">{player.role}</span></div>
                      <span className="jersey-number" aria-hidden="true">{String(player.number).padStart(2, '0')}</span>
                    </div>
                    <p className="motto">“{player.motto}”</p>
                    <div className="stats-list five">
                      <div className="stat-row"><span className="stat-label"><Shield />防守</span><span className="stat-track"><span style={{ width: `${player.stats.defense}%` }} /></span><strong>{player.stats.defense}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Swords />抢断</span><span className="stat-track"><span style={{ width: `${player.stats.steal}%` }} /></span><strong>{player.stats.steal}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Share2 />传球</span><span className="stat-track"><span style={{ width: `${player.stats.pass}%` }} /></span><strong>{player.stats.pass}</strong></div>
                      <div className="stat-row"><span className="stat-label"><BatteryFull />体能</span><span className="stat-track"><span style={{ width: `${player.stats.stamina}%` }} /></span><strong>{player.stats.stamina}</strong></div>
                      <div className="stat-row"><span className="stat-label"><Gauge />速度</span><span className="stat-track"><span style={{ width: `${player.stats.speed}%` }} /></span><strong>{player.stats.speed}</strong></div>
                    </div>
                    <div className="skill-list">
                      {player.skills.map((skill, index) => <div className="skill-row" key={skill.id}>
                        <span className={`skill-kind ${skill.kind}`}>{kindName[skill.kind]}</span>
                        <div><b>{skill.name}<i>{index === 0 ? 'Q' : 'E'} · <Zap />{skill.cost * 10}</i></b><p>{skill.description}</p></div>
                      </div>)}
                    </div>
                    <div className="passive"><Sparkles /><div><b>被动 · {player.passive.name}</b><p>{player.passive.description}</p></div></div>
                  </article>
                )
              })}
            </div>
          </section>
          <div className="selection-spacer" />
          <section className="start-dock">
            <div className="selected-faces">
              {snapshot.selectedOutfield.map((id, index) => <div key={id}><span>0{index + 1}</span><strong className="jersey-mini">#{getDefinition(id).number}</strong><b>{getDefinition(id).name}</b></div>)}
              {Array.from({ length: 4 - snapshot.selectedOutfield.length }, (_, i) => <div className="empty-face" key={i}><Shirt /><b>待选择</b></div>)}
              <div><span>GK</span><strong className="jersey-mini">#{getDefinition(snapshot.selectedKeeper).number}</strong><b>{getDefinition(snapshot.selectedKeeper).name}</b></div>
            </div>
            <div className="start-copy"><span>DYNAMIC REAL-TIME MATCH</span><b>首发阵容 {snapshot.selectedOutfield.length} / 4 · 门将 1 / 1</b><small>{snapshot.message}</small></div>
            <button className="primary-button" disabled={snapshot.selectedOutfield.length !== 4 || !snapshot.selectedKeeper} onClick={() => command({ type: 'start' })}>一键开赛 <ArrowRight /></button>
          </section>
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
              <div className="control-hint"><span><kbd>WASD</kbd> 移动</span><span><kbd>SHIFT</kbd> 冲刺</span><span><kbd>F</kbd> 选择目标传球</span><span><kbd>R</kbd> 射门</span><span><kbd>Q/E</kbd> 技能</span><span><kbd>TAB</kbd> 换人</span></div>
              <div className="realtime-actions">
                <button {...actionProps('pass')}><kbd>F</kbd><span>传球</span></button>
                <button className="shoot-action" {...actionProps('shoot')}><kbd>R</kbd><span>射门</span></button>
              </div>
              <div className="move-pad">
                <button className="move-up" {...actionProps('up')}>▲</button><button className="move-left" {...actionProps('left')}>◀</button>
                <button className="move-down" {...actionProps('down')}>▼</button><button className="move-right" {...actionProps('right')}>▶</button>
              </div>
              {owner?.uid === controlled?.uid && <span className="possession-label">控球中</span>}
            </>}
          </div>
        </section>
      </main>

      {snapshot.duel && <div className="modal-backdrop duel-backdrop"><section className="game-modal duel-modal">
        <span className="modal-icon"><Swords /></span>
        <p className="eyebrow">TIME FROZEN · 临场决断</p><h2>{snapshot.duel.title}</h2><p>{snapshot.duel.detail}</p>
        <div className="duel-actions">
          {options.map((option) => <button key={option.choice} onClick={() => command({ type: 'duel', choice: option.choice })}>
            <b>{option.label}</b><small>{option.hint}</small>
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
        <button className="secondary-button" onClick={() => { command({ type: 'roster' }); finishGame() }}><Users />调整阵容</button>
        <button className="text-button" onClick={() => { command({ type: 'menu' }); finishGame() }}>返回主页</button>
      </section></div>}
    </div>
  )
}

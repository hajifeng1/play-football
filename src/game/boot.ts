import { Match } from './match'
import { PitchRenderer } from './renderer'
import type { GameCommand, InputAction, Snapshot } from './types'

export interface GameSession { match: Match; dispose: () => void }

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number }
    __GAME_READY__?: boolean
    __tacticalGame?: {
      state: () => Snapshot
      command: (command: GameCommand) => void
      shotChance: (bonus?: number) => number | null
      camera: () => { cameraX: number; cameraY: number; worldWidth: number; ballX: number; ballY: number; renderMs: number }
      verifyFinish: (winner: 'home' | 'away') => void
      verifyCarrierDuel: (inOpponentHalf?: boolean) => void
      verifyKeeperDuel: () => void
      verifyKeeperDefenseDuel: () => void
      verifyShotDuel: () => void
      verifyKeeperControl: () => void
      verifyCarrierDefenseDuel: () => void
      oneTwo: () => unknown
    }
  }
}

let session: GameSession | null = null
const keyMap: Partial<Record<string, InputAction>> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyF: 'shoot', Enter: 'pass', NumpadEnter: 'pass',
  KeyQ: 'skill1', KeyE: 'skill2',
}

export function startGame(canvas: HTMLCanvasElement, emit: (snapshot: Snapshot) => void): GameSession {
  stopGame()
  const match = new Match(emit)
  const renderer = new PitchRenderer(canvas, match)
  const send = (command: GameCommand) => match.dispatch(command)
  const onKey = (event: KeyboardEvent) => {
    const action = keyMap[event.code]
    if (action) {
      event.preventDefault()
      if (!event.repeat || event.type === 'keyup') send({ type: 'input', action, down: event.type === 'keydown' })
      return
    }
    if (event.type !== 'keydown' || event.repeat) return
    if (event.code === 'Tab') { event.preventDefault(); send({ type: 'switch' }) }
    else if (event.code === 'Space') {
      event.preventDefault()
      if (match.state.phase === 'menu') send({ type: 'kickoff' })
      else if (match.state.phase === 'roster') send({ type: 'start' })
      else if (match.state.phase === 'paused') send({ type: 'resume' })
      else if (match.state.phase === 'gameover') send({ type: 'restart' })
    } else if (event.code === 'Escape') {
      event.preventDefault()
      if (match.state.phase === 'playing' && !match.state.duel && !match.state.locked) send({ type: 'pause' })
      else if (match.state.phase === 'paused') send({ type: 'resume' })
    } else if (event.code === 'KeyM') send({ type: 'mute' })
  }
  const onResize = () => renderer.resize()
  const onBlur = () => { if (match.state.phase === 'playing' && !match.state.duel && !match.state.locked) send({ type: 'pause' }) }
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKey)
  window.addEventListener('resize', onResize)
  window.addEventListener('blur', onBlur)

  window.__gameProbe = () => {
    const player = match.state.players.find((p) => p.uid === match.state.selectedId)
    return { x: player?.x ?? 0, y: 0, z: player?.y ?? 0 }
  }
  window.__tacticalGame = {
    state: () => match.snapshot(), command: send,
    shotChance: (bonus = 0) => {
      const player = match.state.players.find((p) => p.uid === match.state.selectedId)
      return player ? match.getShotChance(player, bonus) : null
    },
    camera: () => renderer.probe(),
    verifyFinish: (winner) => match.verifyFinish(winner),
    verifyCarrierDuel: (inOpponentHalf = false) => match.verifyCarrierDuel(inOpponentHalf),
    verifyKeeperDuel: () => match.verifyKeeperDuel(),
    verifyKeeperDefenseDuel: () => match.verifyKeeperDefenseDuel(),
    verifyShotDuel: () => match.verifyShotDuel(),
    verifyKeeperControl: () => match.verifyKeeperControl(),
    verifyCarrierDefenseDuel: () => match.verifyCarrierDefenseDuel(),
    oneTwo: () => match.oneTwoDebug(),
  }
  emit(match.snapshot())
  session = {
    match,
    dispose: () => {
      window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey)
      window.removeEventListener('resize', onResize); window.removeEventListener('blur', onBlur)
      renderer.dispose(); match.dispose()
      delete window.__gameProbe; delete window.__tacticalGame; window.__GAME_READY__ = false
    },
  }
  return session
}

export function stopGame(): void { session?.dispose(); session = null }

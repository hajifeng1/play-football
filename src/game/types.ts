export type Team = 'home' | 'away'
export type Phase = 'menu' | 'roster' | 'playing' | 'paused' | 'gameover'
export type SkillKind = 'shot' | 'dribble' | 'pass' | 'tackle' | 'support'
export type InputAction = 'up' | 'down' | 'left' | 'right' | 'sprint' | 'pass' | 'shoot' | 'tackle' | 'skill1' | 'skill2'
export type DuelChoice = 'dribble' | 'pass' | 'shoot' | 'clear' | 'antiDribble' | 'antiShot' | 'dive' | 'catch' | 'oneTwo'

export interface Stats {
  shoot: number
  dribble: number
  pass: number
  defense: number
  steal: number
  stamina: number
  speed: number
}

export interface Skill {
  id: string
  name: string
  kind: SkillKind
  cost: number
  description: string
  target: 'none' | 'cell' | 'teammate' | 'opponent'
  power?: number
}

export interface PlayerDefinition {
  id: string
  name: string
  number: number
  role: string
  roleEn: string
  motto: string
  stats: Stats
  skills: [Skill, Skill]
  passive: { name: string; description: string }
  keeper?: boolean
  colors: { primary: string; secondary: string; skin: string; hair: string }
}

export interface Player extends Stats {
  uid: string
  definitionId: string
  team: Team
  x: number
  y: number
  vx: number
  vy: number
  facingX: number
  facingY: number
  energy: number
  maxEnergy: number
  actionCooldown: number
  tackleCooldown: number
  boostTimer: number
  defenseTimer: number
  skillCooldowns: [number, number]
  controlled: boolean
  isKeeper: boolean
}

export interface Ball {
  ownerId: string | null
  x: number
  y: number
  vx: number
  vy: number
  pickupDelay: number
  lastTouchTeam: Team | null
  shotBy: string | null
  goalIntent: boolean
  keeperJudge: boolean
}

export interface LogItem {
  id: number
  text: string
  tone: 'neutral' | 'good' | 'bad' | 'skill'
}

export interface DuelState {
  kind: 'carrier' | 'carrierDefense' | 'keeperAttack' | 'keeperDefense' | 'shot'
  attackerUid: string
  defenderUid: string | null
  title: string
  detail: string
}

export interface MatchState {
  phase: Phase
  timeLeft: number
  matchDuration: number
  homeScore: number
  awayScore: number
  players: Player[]
  ball: Ball
  selectedId: string | null
  locked: boolean
  goalTimer: number
  message: string
  logs: LogItem[]
  winner: Team | 'draw' | null
  muted: boolean
  selectedOutfield: string[]
  selectedKeeper: string
  shotCharge: number
  charging: boolean
  duel: DuelState | null
  passSelectUid: string | null
}

export interface Snapshot extends MatchState {
  revision: number
  fps: number
}

export type GameCommand =
  | { type: 'toggleRoster'; id: string; slot: 'outfield' | 'keeper' }
  | { type: 'start'; roster?: string[] }
  | { type: 'input'; action: InputAction; down: boolean }
  | { type: 'switch' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'roster' }
  | { type: 'menu' }
  | { type: 'duel'; choice: DuelChoice }
  | { type: 'mute' }

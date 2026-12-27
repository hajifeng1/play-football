export type Team = 'home' | 'away'
export type Phase = 'menu' | 'roster' | 'playing' | 'paused' | 'gameover'
export type SkillKind = 'shot' | 'dribble' | 'pass' | 'tackle' | 'support'
export type InputAction = 'up' | 'down' | 'left' | 'right' | 'sprint' | 'pass' | 'shoot' | 'tackle' | 'skill1' | 'skill2'
export type DuelChoice = 'dribble' | 'pass' | 'shoot' | 'clear' | 'antiDribble' | 'antiShot' | 'dive' | 'catch'
export type DuelMove =
  | 'tackle-power' | 'tackle-skill' | 'tackle-speed' | 'tackle-special'
  | 'block-power' | 'block-skill' | 'block-speed'
  | 'dribble-lob' | 'dribble-split' | 'dribble-cut' | 'dribble-special'
  | 'pass-lob' | 'pass-ground' | 'pass-through' | 'pass-special' | 'pass-onetwo' | 'pass-auto'
  | 'shot-power' | 'shot-drop' | 'shot-quick' | 'shot-special'

export interface Stats {
  power: number
  technique: number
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
  element?: MoveElement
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
  /** 用经验解锁的第二被动 */
  passive2?: { name: string; description: string }
  /** 兼任门将时额外拥有的被动 */
  keeperPassive?: { name: string; description: string }
  keeper?: boolean
  colors: { primary: string; secondary: string; skin: string; hair: string }
  /** 数值已是 1200 标度，跳过重缩放 */
  scaled?: boolean
  /** 可兼任门将（如徐翊峰） */
  keeperEligible?: boolean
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

export type AttackCategory = 'shoot' | 'dribble' | 'pass'
export type DefenseCategory = 'contest' | 'blockpass'
export type MoveElement = 'power' | 'skill' | 'speed'

export interface DuelState {
  kind: 'carrier' | 'carrierDefense' | 'keeperAttack' | 'keeperDefense' | 'shot'
  attackerUid: string
  defenderUid: string | null
  title: string
  detail: string
  stage: 'category' | 'move'
  attackCategory: AttackCategory | null
  defenseCategory: DefenseCategory | null
  /** 对手（AI）预先提交的行动方案 */
  aiPlan?: { cat: AttackCategory | DefenseCategory; move: DuelMove } | null
  /** AI 是否看破玩家的大项 / 小项 */
  aiSeeCategory?: boolean
  aiSeeMove?: boolean
  /** 玩家看破到的对手信息（null 表示未看破） */
  reveal?: { category: string | null; move: string | null }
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
  /** 开球流程：阵容选满后自动开局 */
  quickStart?: boolean
  /** 挑战赛事：每日挑战 / 赛季闯关 */
  challenge?: { mode: 'daily' | 'season'; level: number } | null
}

export interface Snapshot extends MatchState {
  revision: number
  fps: number
}

export type GameCommand =
  | { type: 'toggleRoster'; id: string; slot: 'outfield' | 'keeper' }
  | { type: 'start'; roster?: string[] }
  | { type: 'kickoff' }
  | { type: 'input'; action: InputAction; down: boolean }
  | { type: 'switch' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'roster' }
  | { type: 'menu' }
  | { type: 'duel'; choice: DuelChoice }
  | { type: 'duelCategory'; category: AttackCategory | DefenseCategory }
  | { type: 'duelMove'; move: DuelMove }
  | { type: 'levelUp'; id: string }
  | { type: 'starUp'; id: string }
  | { type: 'unlockPassive2'; id: string }
  | { type: 'challenge'; mode: 'daily' | 'season'; level: number }
  | { type: 'mute' }

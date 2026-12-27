import { storage } from './storage'
import { isSupabaseEnabled, supabase } from './supabase'
import { elementClassOf, getDefinition, type ElementClass } from './data'

/** 卡牌式成长：升级 + 突破升星。升级消耗经验与系别材料；突破消耗碎片与系别材料 */
export const MAX_STAR = 5
/** 每级全五维 +1.5% */
export const LEVEL_GROWTH = 1.5
/** 每星额外 +3% */
export const STAR_GROWTH = 3
export const PASSIVE2_COST = 150
/** 解锁第二被动所需星级 */
export const PASSIVE2_STAR = 3

/** 三套养成材料：技/力/速 系球员各用一套 */
export type MaterialKind = ElementClass
export const MATERIAL_NAME: Record<MaterialKind, string> = { skill: '技巧手册', power: '力量杠铃', speed: '疾风钉鞋' }
export const MATERIAL_CLASS: Record<MaterialKind, string> = { skill: '技', power: '力', speed: '速' }

/** 升一级所需材料数量（按系） */
export function levelMatCost(level: number): number {
  return 1 + Math.floor(level / 5)
}

/** 突破一次所需材料数量（按系） */
export function starMatCost(star: number): number {
  return 3 * star
}

export interface Inventory { skill: number; power: number; speed: number }

export interface GrowthEntry {
  xp: number
  level: number
  star: number
  shards: number
  passive2: boolean
}

/** 当前星级下的等级上限：1星10级，每星+10，5星满级50 */
export function levelCap(star: number): number {
  return Math.min(50, Math.max(1, star) * 10)
}

/** 升到下一级所需经验 */
export function levelCost(level: number): number {
  return 15 + level * 5
}

/** 突破（升星）所需碎片（需先升满当前星级等级） */
export function starCost(star: number): number {
  return 8 * star
}

const KEY = 'playerGrowth'
const INV_KEY = 'inventory'
const SEASON_KEY = 'seasonProgress'
const DAILY_KEY = 'dailyClaim'
const BADGES_KEY = 'badges'
const TOTALS_KEY = 'totals'

/* —— Supabase 同步：本地先写，400ms 防抖后把整包存档推送到云端；启动时整包拉取覆盖本地 —— */
/* 已登录时云存档按账号隔离，未登录则写入公共游客档 */
let syncTimer: number | null = null
let currentUserId: string | null = null

export function setGrowthUser(uid: string | null) {
  currentUserId = uid
}

const rowId = () => currentUserId ?? 'save'

function readBundle() {
  return {
    players: storage.get(KEY, {}),
    inventory: storage.get(INV_KEY, {}),
    season: storage.get(SEASON_KEY, 0),
    daily: storage.get(DAILY_KEY, ''),
    badges: storage.get(BADGES_KEY, []),
    totals: storage.get(TOTALS_KEY, {}),
  }
}

function syncRemote() {
  if (!isSupabaseEnabled || !supabase) return
  if (syncTimer !== null) window.clearTimeout(syncTimer)
  syncTimer = window.setTimeout(() => {
    supabase?.from('player_growth').upsert({ id: rowId(), data: readBundle(), updated_at: new Date().toISOString() }).then(() => {}, () => {})
  }, 400)
}

/** 启动/登录时调用：从 Supabase 拉取该账号的存档；成功返回 true 并已覆盖本地 */
export async function pullRemote(): Promise<boolean> {
  if (!isSupabaseEnabled || !supabase) return false
  try {
    const { data, error } = await supabase.from('player_growth').select('data').eq('id', rowId()).maybeSingle()
    if (error || !data || !data.data) return false
    const bundle = data.data as { players?: unknown } & Record<string, unknown>
    /* 兼容旧格式：整包就是球员成长表 */
    const players = bundle.players ?? bundle
    storage.set(KEY, players)
    if (bundle.players) {
      if (bundle.inventory) storage.set(INV_KEY, bundle.inventory)
      if (typeof bundle.season === 'number') storage.set(SEASON_KEY, bundle.season)
      if (typeof bundle.daily === 'string') storage.set(DAILY_KEY, bundle.daily)
      if (Array.isArray(bundle.badges)) storage.set(BADGES_KEY, bundle.badges)
      if (bundle.totals) storage.set(TOTALS_KEY, bundle.totals)
    }
    return true
  } catch {
    return false
  }
}

export function loadGrowth(): Record<string, GrowthEntry> {
  const raw = storage.get<Record<string, GrowthEntry & { boost?: Record<string, number> }>>(KEY, {})
  /* 旧版按单维加成的存档迁移为等级制：总加成换算成等级 */
  for (const id of Object.keys(raw)) {
    const entry = raw[id] as GrowthEntry & { boost?: Record<string, number> }
    if (entry.boost) {
      const values = Object.values(entry.boost)
      const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
      entry.level = Math.max(0, Math.round(avg / LEVEL_GROWTH))
      entry.star = 1
      delete entry.boost
      raw[id] = entry
    }
    if (typeof entry.star !== 'number' || entry.star < 1) entry.star = 1
    if (typeof entry.level !== 'number') entry.level = 0
    if (typeof entry.shards !== 'number') entry.shards = 0
    entry.level = Math.min(entry.level, levelCap(entry.star))
  }
  return raw as Record<string, GrowthEntry>
}

export function saveGrowth(growth: Record<string, GrowthEntry>) {
  storage.set(KEY, growth)
  syncRemote()
}

/* —— 养成材料库存（按系别，存入云存档整包） —— */
export function loadInventory(): Inventory {
  const raw = storage.get<Partial<Inventory>>(INV_KEY, {})
  return { skill: raw.skill ?? 0, power: raw.power ?? 0, speed: raw.speed ?? 0 }
}

export function saveInventory(inv: Inventory) {
  storage.set(INV_KEY, inv)
  syncRemote()
}

export function addMaterials(kind: MaterialKind, amount: number) {
  const inv = loadInventory()
  inv[kind] = Math.max(0, inv[kind] + amount)
  saveInventory(inv)
}

export function addMaterialsAll(amount: number) {
  const inv = loadInventory()
  inv.skill += amount; inv.power += amount; inv.speed += amount
  saveInventory(inv)
}

export function spendMaterial(kind: MaterialKind, amount: number): boolean {
  const inv = loadInventory()
  if (inv[kind] < amount) return false
  inv[kind] -= amount
  saveInventory(inv)
  return true
}

/* —— 赛季闯关 / 每日挑战 / 累计数据 / 徽章墙 —— */
export const SEASON_LEVELS = 10

export function seasonProgress(): number {
  return storage.get<number>(SEASON_KEY, 0)
}

export function setSeasonProgress(cleared: number) {
  storage.set(SEASON_KEY, Math.min(SEASON_LEVELS, cleared))
  syncRemote()
}

/** 每日挑战：按本地日期一天一次 */
export function todayKey(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function dailyDone(): boolean {
  return storage.get<string>(DAILY_KEY, '') === todayKey()
}

export function markDailyDone() {
  storage.set(DAILY_KEY, todayKey())
  syncRemote()
}

export interface Totals { matches: number; wins: number; goals: number; dribbles: number; daily: number; seasonClears: number }

export function totals(): Totals {
  const raw = storage.get<Partial<Totals>>(TOTALS_KEY, {})
  return { matches: raw.matches ?? 0, wins: raw.wins ?? 0, goals: raw.goals ?? 0, dribbles: raw.dribbles ?? 0, daily: raw.daily ?? 0, seasonClears: raw.seasonClears ?? 0 }
}

export function bumpTotals(patch: Partial<Totals>) {
  const t = totals()
  Object.entries(patch).forEach(([key, value]) => {
    const k = key as keyof Totals
    t[k] = t[k] + (value ?? 0)
  })
  storage.set(TOTALS_KEY, t)
  syncRemote()
}

export interface BadgeDef { id: string; name: string; description: string }

export const BADGES: BadgeDef[] = [
  { id: 'first-win', name: '开门红', description: '取得首场胜利' },
  { id: 'matches-10', name: '绿茵常客', description: '累计完成 10 场比赛' },
  { id: 'goals-30', name: '射手本色', description: '累计打进 30 球' },
  { id: 'breakthrough', name: '突破自我', description: '首次完成球员突破升星' },
  { id: 'passive2', name: '觉醒时刻', description: '首次解锁球员第二被动' },
  { id: 'daily-first', name: '每日一试', description: '完成首次每日挑战' },
  { id: 'daily-7', name: '持之以恒', description: '累计完成 7 次每日挑战' },
  { id: 'season-5', name: '半程冠军', description: '赛季闯关通过第 5 关' },
  { id: 'season-10', name: '赛季封神', description: '通关全部 10 关' },
]

export function unlockedBadges(): string[] {
  return storage.get<string[]>(BADGES_KEY, [])
}

/** 按累计数据与成长进度核验徽章，返回本次新解锁并持久化 */
export function checkBadges(): string[] {
  const t = totals()
  const growth = loadGrowth()
  const got = unlockedBadges()
  const conditions: Record<string, boolean> = {
    'first-win': t.wins >= 1,
    'matches-10': t.matches >= 10,
    'goals-30': t.goals >= 30,
    'breakthrough': Object.values(growth).some((entry) => entry.star >= 2),
    'passive2': Object.values(growth).some((entry) => entry.passive2),
    'daily-first': t.daily >= 1,
    'daily-7': t.daily >= 7,
    'season-5': seasonProgress() >= 5,
    'season-10': seasonProgress() >= SEASON_LEVELS,
  }
  const fresh = BADGES.map((badge) => badge.id).filter((id) => conditions[id] && !got.includes(id))
  if (fresh.length) {
    storage.set(BADGES_KEY, [...got, ...fresh])
    syncRemote()
  }
  return fresh
}

export function entryOf(growth: Record<string, GrowthEntry>, id: string): GrowthEntry {
  return growth[id] ?? { xp: 0, level: 0, star: 1, shards: 0, passive2: false }
}

export function addXp(id: string, amount: number) {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  entry.xp += amount
  growth[id] = entry
  saveGrowth(growth)
}

/** 升级：消耗经验 + 该球员系别材料，全五维提升，返回是否成功 */
export function levelUp(id: string): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  if (entry.level >= levelCap(entry.star)) return false
  const cost = levelCost(entry.level)
  if (entry.xp < cost) return false
  const kind = elementClassOf(getDefinition(id))
  if (!spendMaterial(kind, levelMatCost(entry.level))) return false
  entry.xp -= cost
  entry.level += 1
  growth[id] = entry
  saveGrowth(growth)
  return true
}

/** 突破升星：需升满当前星级等级，消耗球员碎片 + 系别材料，返回是否成功 */
export function starUp(id: string): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  if (entry.star >= MAX_STAR || entry.level < levelCap(entry.star)) return false
  const cost = starCost(entry.star)
  if (entry.shards < cost) return false
  const kind = elementClassOf(getDefinition(id))
  if (!spendMaterial(kind, starMatCost(entry.star))) return false
  entry.shards -= cost
  entry.star += 1
  growth[id] = entry
  saveGrowth(growth)
  return true
}

/** 发放球员碎片 */
export function addShards(id: string, amount: number) {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  entry.shards += amount
  growth[id] = entry
  saveGrowth(growth)
}

/** 解锁第二被动，返回是否成功（需 3 星 + 经验） */
export function buyPassive2(id: string): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  if (entry.passive2 || entry.star < PASSIVE2_STAR || entry.xp < PASSIVE2_COST) return false
  entry.xp -= PASSIVE2_COST
  entry.passive2 = true
  growth[id] = entry
  saveGrowth(growth)
  return true
}

/** 成长总加成（%）：等级×1.5% + (星级-1)×3%，对所有五维一致 */
export function boostPercent(id: string): number {
  const entry = entryOf(loadGrowth(), id)
  return Math.round(entry.level * LEVEL_GROWTH + (entry.star - 1) * STAR_GROWTH)
}

export function hasPassive2(id: string): boolean {
  return entryOf(loadGrowth(), id).passive2
}

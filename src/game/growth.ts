import { storage } from './storage'
import { isSupabaseEnabled, supabase } from './supabase'

/** 卡牌式成长：升级 + 升星。升级消耗经验全面提升五维；升星提高等级上限并附加星级加成 */
export const MAX_STAR = 5
/** 每级全五维 +1.5% */
export const LEVEL_GROWTH = 1.5
/** 每星额外 +3% */
export const STAR_GROWTH = 3
export const PASSIVE2_COST = 150
/** 解锁第二被动所需星级 */
export const PASSIVE2_STAR = 3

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

/* —— Supabase 同步：本地先写，400ms 防抖后推送到云端；启动时从云端拉取覆盖本地 —— */
/* 已登录时云存档按账号隔离，未登录则写入公共游客档 */
let syncTimer: number | null = null
let currentUserId: string | null = null

export function setGrowthUser(uid: string | null) {
  currentUserId = uid
}

const rowId = () => currentUserId ?? 'save'

function syncRemote(growth: Record<string, GrowthEntry>) {
  if (!isSupabaseEnabled || !supabase) return
  if (syncTimer !== null) window.clearTimeout(syncTimer)
  syncTimer = window.setTimeout(() => {
    supabase?.from('player_growth').upsert({ id: rowId(), data: growth, updated_at: new Date().toISOString() }).then(() => {}, () => {})
  }, 400)
}

/** 启动/登录时调用：从 Supabase 拉取该账号的存档；成功返回 true 并已覆盖本地 */
export async function pullRemote(): Promise<boolean> {
  if (!isSupabaseEnabled || !supabase) return false
  try {
    const { data, error } = await supabase.from('player_growth').select('data').eq('id', rowId()).maybeSingle()
    if (error || !data || !data.data) return false
    storage.set(KEY, data.data as Record<string, GrowthEntry>)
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
  syncRemote(growth)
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

/** 升级：消耗经验，全五维提升，返回是否成功 */
export function levelUp(id: string): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  if (entry.level >= levelCap(entry.star)) return false
  const cost = levelCost(entry.level)
  if (entry.xp < cost) return false
  entry.xp -= cost
  entry.level += 1
  growth[id] = entry
  saveGrowth(growth)
  return true
}

/** 突破升星：需升满当前星级等级，消耗球员碎片，返回是否成功 */
export function starUp(id: string): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  if (entry.star >= MAX_STAR || entry.level < levelCap(entry.star)) return false
  const cost = starCost(entry.star)
  if (entry.shards < cost) return false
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

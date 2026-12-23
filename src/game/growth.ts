import { storage } from './storage'
import { isSupabaseEnabled, supabase } from './supabase'

/** 可成长的五维属性（体能影响体能上限，其余影响临场判定） */
export const GROW_STATS = ['dribble', 'stamina', 'speed', 'power', 'technique'] as const
export type GrowStat = (typeof GROW_STATS)[number]

export const BOOST_CAP = 15
export const BOOST_COST = 10
export const PASSIVE2_COST = 120

export interface GrowthEntry {
  xp: number
  boost: Partial<Record<GrowStat, number>>
  passive2: boolean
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
  return storage.get<Record<string, GrowthEntry>>(KEY, {})
}

export function saveGrowth(growth: Record<string, GrowthEntry>) {
  storage.set(KEY, growth)
  syncRemote(growth)
}

export function entryOf(growth: Record<string, GrowthEntry>, id: string): GrowthEntry {
  return growth[id] ?? { xp: 0, boost: {}, passive2: false }
}

export function addXp(id: string, amount: number) {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  entry.xp += amount
  growth[id] = entry
  saveGrowth(growth)
}

/** 购买 1% 属性成长，返回是否成功 */
export function buyBoost(id: string, stat: GrowStat): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  const current = entry.boost[stat] ?? 0
  if (current >= BOOST_CAP || entry.xp < BOOST_COST) return false
  entry.xp -= BOOST_COST
  entry.boost[stat] = current + 1
  growth[id] = entry
  saveGrowth(growth)
  return true
}

/** 解锁第二被动，返回是否成功 */
export function buyPassive2(id: string): boolean {
  const growth = loadGrowth()
  const entry = entryOf(growth, id)
  if (entry.passive2 || entry.xp < PASSIVE2_COST) return false
  entry.xp -= PASSIVE2_COST
  entry.passive2 = true
  growth[id] = entry
  saveGrowth(growth)
  return true
}

export function boostPercent(id: string, stat: GrowStat): number {
  return entryOf(loadGrowth(), id).boost[stat] ?? 0
}

export function hasPassive2(id: string): boolean {
  return entryOf(loadGrowth(), id).passive2
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabaseConfig'

/** 配置仍是占位符时视为未启用，游戏退回 localStorage 存档 */
export const isSupabaseEnabled = !SUPABASE_URL.includes('你的项目') && SUPABASE_ANON_KEY.length > 20

export const supabase: SupabaseClient | null = isSupabaseEnabled
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
  : null

import { isSupabaseEnabled, supabase } from './supabase'

export interface AuthUser {
  uid: string
  email: string
}

export interface AuthResult {
  ok: boolean
  needsConfirm?: boolean
  error: string
}

export async function getSessionUser(): Promise<AuthUser | null> {
  if (!isSupabaseEnabled || !supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    const user = data.session?.user
    return user ? { uid: user.id, email: user.email ?? '' } : null
  } catch {
    return null
  }
}

/** 订阅登录状态变化，返回取消订阅函数 */
export function onAuthChange(callback: (user: AuthUser | null) => void): () => void {
  if (!isSupabaseEnabled || !supabase) return () => {}
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user
    callback(user ? { uid: user.id, email: user.email ?? '' } : null)
  })
  return () => data.subscription.unsubscribe()
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  if (!isSupabaseEnabled || !supabase) return { ok: false, error: '云端未配置' }
  const { error } = await supabase.auth.signUp({ email, password })
  if (error) return { ok: false, error: error.message }
  /* 注册后是否直接有会话，取决于控制台是否开启邮箱确认 */
  const user = await getSessionUser()
  return user ? { ok: true, error: '' } : { ok: true, needsConfirm: true, error: '' }
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  if (!isSupabaseEnabled || !supabase) return { ok: false, error: '云端未配置' }
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { ok: false, error: error.message }
  return { ok: true, error: '' }
}

export async function signOut(): Promise<void> {
  if (!isSupabaseEnabled || !supabase) return
  await supabase.auth.signOut().then(() => {}, () => {})
}

import type { PlayerDefinition, Skill, Stats } from './types'

/** 属性上限 1200：原始设计值 ×12 */
export const STAT_MAX = 1200

const skill = (
  id: string,
  name: string,
  kind: Skill['kind'],
  cost: number,
  description: string,
  power = 0,
  element: Skill['element'] = 'skill',
): Skill => ({ id, name, kind, cost, description, target: 'none', power, element })

const RAW_PLAYERS: PlayerDefinition[] = [
  {
    id: 'han', name: '韩霆', number: 1, role: '守护神', roleEn: 'GOALKEEPER', keeper: true,
    motto: '想进球，先问过我的手套。',
    stats: { power: 84, technique: 60, shoot: 30, dribble: 40, pass: 58, defense: 94, steal: 72, stamina: 88, speed: 66 },
    skills: [
      skill('han-dive', '高接低挡', 'support', 1, '4 秒内大幅提升扑救与封堵能力。', 30, 'skill'),
      skill('han-rush', '出击摘球', 'tackle', 2, '弃门出击，扩大摘球范围。', 26, 'power'),
    ],
    passive: { name: '门线直觉', description: '自动扑救与接球判定额外提高。' },
    passive2: { name: '门神降世', description: '全部扑救与接球判定额外提高 6%。' },
    colors: { primary: '#f4b942', secondary: '#4a2f0a', skin: '#d9a47e', hair: '#151210' },
  },
  {
    id: 'cen', name: '岑寂', number: 22, role: '冷静城墙', roleEn: 'GOALKEEPER', keeper: true,
    motto: '沉默，但从不失手。',
    stats: { power: 78, technique: 66, shoot: 26, dribble: 36, pass: 62, defense: 90, steal: 78, stamina: 82, speed: 60 },
    skills: [
      skill('cen-catch', '稳健接球', 'support', 1, '4 秒内大幅提高接球稳定性。', 30, 'skill'),
      skill('cen-pos', '指挥防线', 'support', 2, '全队防守提升，并小幅恢复体能。', 18, 'skill'),
    ],
    passive: { name: '零失误', description: '接球类判定失败时，仍有一定概率把球挡出。' },
    passive2: { name: '永不脱手', description: '接球脱手时，40% 概率仍将球挡出。' },
    colors: { primary: '#a88df2', secondary: '#241b3d', skin: '#c98d66', hair: '#0e0e0e' },
  },
  /* —— 导入球员（数值已为 1200 标度，不再重缩放） —— */
  {
    id: 'xuyf', name: '徐翊峰', number: 99, role: '红五星 · 全能锋霸', roleEn: 'ALL-ROUND STAR', keeperEligible: true,
    motto: '五星出东方，无懈可击。',
    scaled: true,
    stats: { shoot: 400, power: 400, dribble: 400, stamina: 400, pass: 400, technique: 400, defense: 400, steal: 600, speed: 600 },
    skills: [
      skill('xuyf-shot', '巨星重炮', 'shot', 2, '立即全力轰门，球速与进球率大幅提升。', 22, 'power'),
      skill('xuyf-dribble', '碾压式过人', 'dribble', 2, '力量生吃防守者，短时间内极难被抢断。', 32, 'power'),
    ],
    passive: { name: '五星锋芒', description: '所有临场决断的基础成功率额外提高 5%。' },
    passive2: { name: '星芒爆发', description: '五星锋芒效果翻倍：临场决断基础成功率额外提高 10%。' },
    keeperPassive: { name: '最后的希望 · 守恒', description: '敌方在禁区外射门时扑球必定成功；平时扑球与接球概率相同，且对方射门力量越大，守门成功率越高。' },
    colors: { primary: '#ff4d4d', secondary: '#3d0f0f', skin: '#e9b58d', hair: '#1a1a1a' },
  },
  {
    id: 'chensc', name: '陈思聪', number: 58, role: '黑一星 · 疾风快马', roleEn: 'SPEEDSTER',
    motto: '一星又如何，跑过你只需一步。',
    scaled: true,
    stats: { shoot: 112, power: 94, dribble: 139, stamina: 194, pass: 145, technique: 200, defense: 93, steal: 438, speed: 521 },
    skills: [
      skill('chensc-tackle', '疾风断球', 'tackle', 1, '伸腿快抢，成功后立即发动反击。', 26, 'speed'),
      skill('chensc-dribble', '闪电冲刺', 'dribble', 1, '爆发长途奔袭，摆脱身边所有防守者。', 34, 'speed'),
    ],
    passive: { name: '越跑越快', description: '冲刺消耗降低，摆脱抢断后恢复少量体能。' },
    passive2: { name: '疾风之影', description: '冲刺消耗进一步降低，摆脱抢断后恢复更多体能。' },
    colors: { primary: '#2b2b2b', secondary: '#101010', skin: '#d9a47e', hair: '#000000' },
  },
  {
    id: 'wangs', name: '王晟', number: 35, role: '红二黑二 · 雷霆重炮', roleEn: 'CANNON',
    motto: '防线？我一炮轰穿。',
    scaled: true,
    stats: { shoot: 374, power: 340, dribble: 132, stamina: 400, pass: 152, technique: 211, defense: 12, steal: 600, speed: 600 },
    skills: [
      skill('wangs-shot', '雷霆重射', 'shot', 2, '蓄力重炮，球速极快且势大力沉。', 26, 'power'),
      skill('wangs-support', '力量卡位', 'support', 1, '4 秒内大幅提升防守对抗能力。', 24, 'power'),
    ],
    passive: { name: '孤注一掷', description: '射门威力惊人，但防守几乎形同虚设。' },
    passive2: { name: '炮火连天', description: '所有射门的基础进球率额外提高 8%。' },
    colors: { primary: '#ff6a2b', secondary: '#33150a', skin: '#e8b48c', hair: '#2b1b16' },
  },
  {
    id: 'martin', name: '马丁', number: 5, role: '黑一星 · 铁闸', roleEn: 'GATEKEEPER',
    motto: '此路不通。',
    scaled: true,
    stats: { shoot: 90, power: 110, dribble: 90, stamina: 110, pass: 100, technique: 120, defense: 200, steal: 342, speed: 449 },
    skills: [
      skill('martin-tackle', '铁闸封堵', 'tackle', 1, '正面硬抢，成功后立即组织反击。', 24, 'power'),
      skill('martin-support', '屏障护框', 'support', 1, '4 秒内提升防守与传球稳定性。', 22, 'power'),
    ],
    passive: { name: '人墙本能', description: '防守时移动速度小幅提升。' },
    passive2: { name: '不动如山', description: '贴身防守时，对方过人成功率额外降低 5%。' },
    colors: { primary: '#2b2b2b', secondary: '#0d1a12', skin: '#8a5a3b', hair: '#111111' },
  },
  {
    id: 'xuzw', name: '徐宗煒', number: 13, role: '黑五星 · 节奏大师', roleEn: 'MAESTRO',
    motto: '五星之黑，藏锋于巧。',
    scaled: true,
    stats: { shoot: 189, power: 300, dribble: 200, stamina: 201, pass: 172, technique: 312, defense: 400, steal: 537, speed: 512 },
    skills: [
      skill('xuzw-pass', '黑星直塞', 'pass', 2, '技巧直塞防线身后，球路飘忽难断。', 28, 'skill'),
      skill('xuzw-dribble', '魅影变向', 'dribble', 1, '连续变向晃开防守，获得推进空间。', 30, 'skill'),
    ],
    passive: { name: '五黑洞察', description: '贴身决断中看破小项的概率翻倍。' },
    passive2: { name: '五黑全视', description: '看破小项的概率提升至 75%。' },
    colors: { primary: '#b04df2', secondary: '#221033', skin: '#edbd96', hair: '#14100e' },
  },
  {
    id: 'wangrz', name: '王瑞择', number: 45, role: '红二星 · 重锤', roleEn: 'HAMMER',
    motto: '一脚定音。',
    scaled: true,
    stats: { shoot: 394, power: 400, dribble: 110, stamina: 191, pass: 103, technique: 121, defense: 70, steal: 433, speed: 329 },
    skills: [
      skill('wangrz-shot', '重锤射门', 'shot', 2, '力量重炮，近距离几乎无解。', 24, 'power'),
      skill('wangrz-dribble', '蛮牛护球', 'dribble', 1, '用身体护住球权，难以被抢断。', 26, 'power'),
    ],
    passive: { name: '重剑无锋', description: '射门基础威力额外提高 8%。' },
    passive2: { name: '一锤定音', description: '射门基础威力再提高 8%（与重剑无锋叠加）。' },
    colors: { primary: '#ff4d4d', secondary: '#2a0d0d', skin: '#c98d66', hair: '#101010' },
  },
  {
    id: 'liyc', name: '李昱诚', number: 24, role: '红三黑二 · 流云剑客', roleEn: 'FENCER',
    motto: '剑走偏锋，球随心动。',
    scaled: true,
    stats: { shoot: 312, power: 322, dribble: 312, stamina: 310, pass: 235, technique: 400, defense: 146, steal: 537, speed: 572 },
    skills: [
      skill('liyc-dribble', '剑舞连过', 'dribble', 2, '技巧连过两人，长距离摆脱防守。', 30, 'skill'),
      skill('liyc-tackle', '流星抢断', 'tackle', 1, '速度滑抢，抢先一步断下皮球。', 26, 'speed'),
    ],
    passive: { name: '行云流水', description: '成功过人后，恢复少量体能。' },
    passive2: { name: '剑心通明', description: '过人决断的基础成功率额外提高 5%。' },
    colors: { primary: '#4dc3ff', secondary: '#0d2333', skin: '#efbf9d', hair: '#1a1a22' },
  },
  {
    id: 'chenmh', name: '陈铭翰', number: 17, role: '红一黑三 · 暗影猎手', roleEn: 'HUNTER',
    motto: '影子到位，箭已离弦。',
    scaled: true,
    stats: { shoot: 100, power: 192, dribble: 129, stamina: 312, pass: 228, technique: 311, defense: 300, steal: 532, speed: 589 },
    skills: [
      skill('chenmh-shot', '三星弧线', 'shot', 2, '技巧弧线球，绕开封堵钻向死角。', 22, 'skill'),
      skill('chenmh-tackle', '猎手截击', 'tackle', 1, '速度上抢，中途截断传球。', 26, 'speed'),
    ],
    passive: { name: '暗影潜行', description: '无球跑动速度小幅提升。' },
    passive2: { name: '影袭', description: '所有抢断判定的成功率额外提高 5%。' },
    colors: { primary: '#8a8a8a', secondary: '#151515', skin: '#e8b48c', hair: '#0e0e0e' },
  },
  {
    id: 'yuanym', name: '袁煜明', number: 44, role: '红一黑一 · 重装坦克', roleEn: 'TANK',
    motto: '撞开你，再谈下一步。',
    scaled: true,
    stats: { shoot: 101, power: 400, dribble: 97, stamina: 173, pass: 343, technique: 213, defense: 231, steal: 431, speed: 312 },
    skills: [
      skill('yuanym-dribble', '坦克推进', 'dribble', 2, '力量碾压式推进，撞开贴身防守。', 30, 'power'),
      skill('yuanym-pass', '长传重炮', 'pass', 1, '力量长传直达前场，球速快且稳。', 24, 'power'),
    ],
    passive: { name: '重装铠甲', description: '被抢断判定时，对方成功率小幅降低。' },
    passive2: { name: '重装碾压', description: '被抢断判定时，对方成功率再降低 5%。' },
    colors: { primary: '#d24d2b', secondary: '#2b0f08', skin: '#d9a47e', hair: '#151210' },
  },
]

const scaleStats = (player: PlayerDefinition): PlayerDefinition => player.scaled ? player : ({
  ...player,
  stats: Object.fromEntries(
    Object.entries(player.stats).map(([key, value]) => [key, Math.min(STAT_MAX, Math.round(value * 12))]),
  ) as unknown as Stats,
})

export const PLAYERS: PlayerDefinition[] = RAW_PLAYERS.map(scaleStats)

export const OUTFIELD_PLAYERS = PLAYERS.filter((player) => !player.keeper)
export const KEEPER_PLAYERS = PLAYERS.filter((player) => player.keeper || player.keeperEligible)

/** 球员系别：技巧/力量/速度三项中的最高项决定该球员属于 技/力/速 哪一系，同系球员共用一套养成材料 */
export type ElementClass = 'skill' | 'power' | 'speed'
export const ELEMENT_CLASS_NAME: Record<ElementClass, string> = { skill: '技', power: '力', speed: '速' }
export const ELEMENT_CLASS_FULL: Record<ElementClass, string> = { skill: '技巧系', power: '力量系', speed: '速度系' }
export function elementClassOf(def: PlayerDefinition): ElementClass {
  const s = def.stats
  if (s.power >= s.technique && s.power >= s.speed) return 'power'
  if (s.speed >= s.technique) return 'speed'
  return 'skill'
}
export const getDefinition = (id: string) => PLAYERS.find((player) => player.id === id)!
export const DEFAULT_OUTFIELD = ['xuyf', 'chensc', 'wangs', 'liyc']
export const DEFAULT_KEEPER = 'han'
/** 一场 = 90 游戏分钟，流速 1 游戏分钟/现实 2 秒（30 倍），实际约 3 分钟 */
export const MATCH_DURATION = 5400
export const FIELD = { width: 14, height: 9.1, goalTop: 3.55, goalBottom: 5.55 }

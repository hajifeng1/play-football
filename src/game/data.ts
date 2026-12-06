import type { PlayerDefinition, Skill } from './types'

const skill = (
  id: string,
  name: string,
  kind: Skill['kind'],
  cost: number,
  description: string,
  power = 0,
): Skill => ({ id, name, kind, cost, description, target: 'none', power })

export const PLAYERS: PlayerDefinition[] = [
  {
    id: 'lin', name: '林焰', number: 9, role: '锋线杀手', roleEn: 'STRIKER',
    motto: '球门之前，只需要一瞬间。',
    stats: { shoot: 96, dribble: 84, pass: 66, defense: 40, steal: 52, stamina: 74, speed: 82 },
    skills: [
      skill('lin-shot', '烈焰抽射', 'shot', 2, '立即大力射门，球速与进球率提升。', 18),
      skill('lin-dribble', '单车突围', 'dribble', 1, '爆发冲刺，短时间内更难被抢断。', 30),
    ],
    passive: { name: '终结本能', description: '所有射门的基础进球率额外提高 10%。' },
    colors: { primary: '#d7ff55', secondary: '#182514', skin: '#e9b58d', hair: '#20201d' },
  },
  {
    id: 'luo', name: '洛川', number: 10, role: '中场节拍器', roleEn: 'PLAYMAKER',
    motto: '看见那条不存在的传球线。',
    stats: { shoot: 70, dribble: 80, pass: 96, defense: 62, steal: 48, stamina: 80, speed: 70 },
    skills: [
      skill('luo-pass', '手术刀传球', 'pass', 2, '立即精准直塞最合适队友，球速更快且不易被拦截。', 30),
      skill('luo-dribble', '回旋舞步', 'dribble', 1, '瞬间变向加速，摆脱身边防守者。', 25),
    ],
    passive: { name: '余热', description: '成功传球后，传球者额外回复体能。' },
    colors: { primary: '#f2f0e8', secondary: '#243d36', skin: '#d9a47e', hair: '#382a24' },
  },
  {
    id: 'shi', name: '石岳', number: 4, role: '后场铁壁', roleEn: 'DEFENDER',
    motto: '这条防线，到此为止。',
    stats: { shoot: 48, dribble: 54, pass: 66, defense: 96, steal: 90, stamina: 86, speed: 58 },
    skills: [
      skill('shi-tackle', '铁壁抢断', 'tackle', 2, '扩大抢断范围并大幅提高本次抢断判定。', 30),
      skill('shi-block', '封堵防线', 'support', 1, '4 秒内提升防守与身体对抗能力。', 25),
    ],
    passive: { name: '压迫气场', description: '附近持球对手的移动速度降低。' },
    colors: { primary: '#d7ff55', secondary: '#182514', skin: '#b87854', hair: '#151515' },
  },
  {
    id: 'xing', name: '星野', number: 7, role: '边路魔术师', roleEn: 'WINGER',
    motto: '防守者只能看见残影。',
    stats: { shoot: 82, dribble: 96, pass: 72, defense: 42, steal: 58, stamina: 72, speed: 94 },
    skills: [
      skill('xing-dribble', '幻影突破', 'dribble', 2, '长距离高速突破，并短暂提高抗抢断能力。', 35),
      skill('xing-shot', '凌空斩', 'shot', 2, '立即完成超高速射门。', 22),
    ],
    passive: { name: '节奏大师', description: '成功摆脱抢断后，恢复少量体能。' },
    colors: { primary: '#f2f0e8', secondary: '#243d36', skin: '#edbd96', hair: '#142531' },
  },
  {
    id: 'qin', name: '秦越', number: 8, role: '全能引擎', roleEn: 'BOX TO BOX',
    motto: '攻防转换，从现在开始。',
    stats: { shoot: 66, dribble: 74, pass: 86, defense: 82, steal: 80, stamina: 90, speed: 78 },
    skills: [
      skill('qin-support', '全域指挥', 'support', 2, '全队立即回复体能，持续推进攻防。'),
      skill('qin-tackle', '反击抢断', 'tackle', 2, '伸腿扩大抢断范围，成功后可迅速反击。', 22),
    ],
    passive: { name: '精确制导', description: '普通传球速度与接球容错提高。' },
    colors: { primary: '#d7ff55', secondary: '#182514', skin: '#c98d66', hair: '#2b1b16' },
  },
  {
    id: 'su', name: '苏岚', number: 6, role: '自由人', roleEn: 'LIBERO',
    motto: '永远比对手多跑一步。',
    stats: { shoot: 60, dribble: 72, pass: 78, defense: 76, steal: 88, stamina: 96, speed: 76 },
    skills: [
      skill('su-support', '体能分配', 'support', 1, '自己与最近队友立即回复体能。'),
      skill('su-tackle', '飞身滑铲', 'tackle', 2, '超远距离滑铲，快速封堵持球者。', 25),
    ],
    passive: { name: '不倦奔跑', description: '体能恢复速度更快，冲刺消耗更低。' },
    colors: { primary: '#f2f0e8', secondary: '#243d36', skin: '#efbf9d', hair: '#492d24' },
  },
  {
    id: 'chen', name: '陈锋', number: 11, role: '疾风边锋', roleEn: 'SPEEDSTER',
    motto: '速度就是答案。',
    stats: { shoot: 76, dribble: 88, pass: 60, defense: 38, steal: 50, stamina: 70, speed: 98 },
    skills: [
      skill('chen-dribble', '疾风冲刺', 'dribble', 2, '超高速长途奔袭，持续更久。', 38),
      skill('chen-shot', '追风抽射', 'shot', 2, '移动中直接起脚，球速极快。', 20),
    ],
    passive: { name: '弯道加速', description: '冲刺时额外提速，且变向更灵活。' },
    colors: { primary: '#d7ff55', secondary: '#182514', skin: '#e8b48c', hair: '#101010' },
  },
  {
    id: 'bai', name: '白雪', number: 14, role: '屏障后腰', roleEn: 'ANCHOR',
    motto: '先断球，再谈进攻。',
    stats: { shoot: 54, dribble: 66, pass: 84, defense: 90, steal: 84, stamina: 84, speed: 64 },
    skills: [
      skill('bai-tackle', '正面拦截', 'tackle', 2, '正面硬抢，成功后立即组织反击。', 28),
      skill('bai-support', '中场屏障', 'support', 1, '4 秒内提升防守与传球稳定性。', 22),
    ],
    passive: { name: '选位专家', description: '防守时移动速度小幅提升。' },
    colors: { primary: '#f2f0e8', secondary: '#243d36', skin: '#f3cdb2', hair: '#1a1a22' },
  },
  {
    id: 'han', name: '韩霆', number: 1, role: '守护神', roleEn: 'GOALKEEPER', keeper: true,
    motto: '想进球，先问过我的手套。',
    stats: { shoot: 30, dribble: 40, pass: 58, defense: 94, steal: 72, stamina: 88, speed: 66 },
    skills: [
      skill('han-dive', '高接低挡', 'support', 1, '4 秒内大幅提升扑救与封堵能力。', 30),
      skill('han-rush', '出击摘球', 'tackle', 2, '弃门出击，扩大摘球范围。', 26),
    ],
    passive: { name: '门线直觉', description: '自动扑救与接球判定额外提高。' },
    colors: { primary: '#f4b942', secondary: '#4a2f0a', skin: '#d9a47e', hair: '#151210' },
  },
  {
    id: 'cen', name: '岑寂', number: 22, role: '冷静城墙', roleEn: 'GOALKEEPER', keeper: true,
    motto: '沉默，但从不失手。',
    stats: { shoot: 26, dribble: 36, pass: 62, defense: 90, steal: 78, stamina: 82, speed: 60 },
    skills: [
      skill('cen-catch', '稳健接球', 'support', 1, '4 秒内大幅提高接球稳定性。', 30),
      skill('cen-pos', '指挥防线', 'support', 2, '全队防守提升，并小幅恢复体能。', 18),
    ],
    passive: { name: '零失误', description: '接球类判定失败时，仍有一定概率把球挡出。' },
    colors: { primary: '#a88df2', secondary: '#241b3d', skin: '#c98d66', hair: '#0e0e0e' },
  },
]

export const OUTFIELD_PLAYERS = PLAYERS.filter((player) => !player.keeper)
export const KEEPER_PLAYERS = PLAYERS.filter((player) => player.keeper)
export const getDefinition = (id: string) => PLAYERS.find((player) => player.id === id)!
export const DEFAULT_OUTFIELD = ['lin', 'luo', 'shi', 'xing']
export const DEFAULT_KEEPER = 'han'
export const MATCH_DURATION = 90
export const FIELD = { width: 14, height: 9.1, goalTop: 3.55, goalBottom: 5.55 }

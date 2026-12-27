import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DIST = join(ROOT, 'dist')
const SHOTS = join(ROOT, 'verification-shots')
if (!existsSync(join(DIST, 'index.html'))) throw new Error('Run npm run build first')
await mkdir(SHOTS, { recursive: true })
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' }
const server = createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0]
    const raw = path === '/' ? '/index.html' : path
    const file = resolve(DIST, '.' + decodeURIComponent(raw))
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return }
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }); res.end(data)
  } catch { res.writeHead(404).end() }
})
await new Promise((r) => server.listen(0, r))
const port = server.address().port
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
/* 拦截 Supabase：验证环境使用隔离的本地存档，避免读写真实的云端公共档 */
await page.route('**://*.supabase.co/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":null}' }))
const errors = []
const checks = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
page.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${r.url()}`) })
const check = (condition, name) => {
  if (!condition) throw new Error(`VERIFY FAIL: ${name}`)
  checks.push(name); console.log(`PASS: ${name}`)
}
const state = () => page.evaluate(() => window.__tacticalGame.state())
const camera = () => page.evaluate(() => window.__tacticalGame.camera())
const controlled = async () => { const s = await state(); return s.players.find((p) => p.uid === s.selectedId) }
const restart = async () => {
  await page.evaluate(() => window.__tacticalGame.command({ type: 'restart' }))
  await page.waitForTimeout(80)
}
const hold = async (key, ms) => {
  await page.keyboard.down(key)
  await page.waitForTimeout(ms)
  await page.keyboard.up(key)
  await page.waitForTimeout(40)
}
const waitPlaying = () => page.waitForFunction(() => window.__tacticalGame?.state().phase === 'playing')
const duelLabels = () => page.locator('.duel-actions button b').allTextContents()

try {
  await page.goto(`http://127.0.0.1:${port}/?verify=1`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.login-page .guest-enter')
  check(await page.locator('.login-page').count() === 1 && await page.locator('.menu-hero h1').count() === 0, 'login gate blocks the main menu before sign-in')
  check(await page.locator('.auth-email').count() === 1 && await page.locator('.auth-password').count() === 1, 'login screen offers account register and login inputs')
  await page.locator('.guest-enter').click()
  await page.waitForFunction(() => window.__GAME_READY__ === true)
  check((await state()).phase === 'menu', 'game boots into the main menu phase')
  check(await page.locator('.menu-hero h1').count() === 1 && (await page.locator('.menu-hero h1').innerText()).includes('无限突破'), 'guest entry reaches the main menu title')
  check(await page.locator('.menu-keys > div').count() === 8, 'main menu shows the full controls overview')
  await page.screenshot({ path: join(SHOTS, '00-menu.png') })

  await page.locator('.menu-actions .secondary-button').click()
  await page.waitForTimeout(120)
  check((await state()).phase === 'roster' && (await state()).quickStart === false, 'players button from the main menu opens the collection')
  check((await page.locator('.player-card').nth(0).locator('.card-select').innerText()).includes('查看详情'), 'collection cards open the dedicated player screen')
  check(await page.locator('.player-card .class-chip').count() === 12, 'every player card shows its skill-power-speed class chip')
  await page.locator('.player-card').nth(0).locator('.card-select').click()
  await page.waitForTimeout(120)
  check(await page.locator('.player-detail').count() === 1 && await page.locator('.player-detail .growth-stats button').count() === 2, 'player detail screen shows growth and breakthrough controls')
  check((await page.locator('.player-detail').innerText()).includes('突破'), 'star-up is presented as breakthrough costing shards')
  await page.locator('.player-detail .detail-head .icon-button').click()
  await page.waitForTimeout(80)
  await page.evaluate(() => window.__tacticalGame.command({ type: 'menu' }))
  await page.waitForTimeout(80)
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  check((await state()).phase === 'roster' && (await state()).quickStart === true, 'Space from the main menu enters kickoff team building')

  await page.evaluate(() => { const g = window.__tacticalGame; g.command({ type: 'toggleRoster', id: g.state().selectedOutfield[3], slot: 'outfield' }) })
  await page.waitForTimeout(60)
  check((await state()).phase === 'roster', 'incomplete squad waits in quick-start mode')
  await page.evaluate(() => window.__tacticalGame.command({ type: 'toggleRoster', id: 'martin', slot: 'outfield' }))
  await page.waitForTimeout(120)
  check((await state()).phase === 'roster', 'completing the squad no longer auto-starts the match')
  await page.locator('.start-dock .primary-button').click()
  await page.waitForFunction(() => window.__tacticalGame.state().phase === 'playing', null, { timeout: 3000 })
  check(true, 'one-click start button begins the match in kickoff mode')
  await page.evaluate(() => window.__tacticalGame.command({ type: 'menu' }))
  await page.waitForTimeout(120)
  check((await state()).phase === 'menu', 'menu command abandons the match back to the main menu')
  await page.locator('.menu-actions .secondary-button').click()
  await page.waitForTimeout(80)
  check((await state()).phase === 'roster' && (await state()).quickStart === false, 'players button returns to the pure collection (no match entry)')

  check(await page.locator('.player-card').count() === 12, 'twelve complete player cards render (nine outfield plus three keepers)')
  check(await page.locator('.player-card.picked').count() === 5, 'default four-player roster and one keeper are selected')
  check(await page.locator('.portrait, .player-card img').count() === 0, 'generated player portraits are completely removed')
  check(await page.locator('.stats-list.five .stat-row').count() === 102, 'all players show the nine attributes including power technique and speed')
  check((await page.locator('.player-card').nth(0).locator('.stat-row strong').first().innerText()) === '400', 'imported players keep their given 1200-scale stats (shoot 400)')
  check(await page.locator('.player-card .skill-row').count() === 24 && await page.locator('.player-card .passive').count() === 13, 'every player has two skills and one passive (xuyf shows an extra keeper passive)')
  await page.screenshot({ path: join(SHOTS, '01-roster.png') })

  await page.evaluate(() => window.__tacticalGame.command({ type: 'kickoff' }))
  await page.waitForTimeout(80)
  await page.locator('.player-card').nth(0).locator('.card-select').click()
  check(await page.locator('.start-dock .primary-button').isDisabled(), 'start is blocked with incomplete outfield roster')
  await page.locator('.player-card').nth(0).locator('.card-select').click()
  check(await page.locator('.player-card.picked').count() === 5 && !(await page.locator('.start-dock .primary-button').isDisabled()), 'roster can be restored to four outfield players plus keeper')
  await page.locator('.start-dock .primary-button').click()
  await waitPlaying()
  const squad = await state()
  check(squad.players.length === 10 && squad.players.filter((p) => p.isKeeper).length === 2, 'one-click start creates five players per side including a chosen keeper')
  check(await page.locator('.basic-actions, .end-turn').count() === 0, 'old turn-based selection panel is absent')

  await page.waitForTimeout(1300)
  let cam = await camera()
  console.log(`CAMERA: ${JSON.stringify(cam)}`)
  check(cam.worldWidth < 9.5 && Math.abs(cam.ballX - 720) < 240 && Math.abs(cam.ballY - 450) < 220, 'dynamic camera centers the moving football')
  const camBefore = cam.cameraX, zoomBefore = cam.worldWidth
  await page.keyboard.down('KeyD')
  await page.waitForTimeout(700)
  cam = await camera()
  check(cam.cameraX > camBefore + .3 && cam.worldWidth < zoomBefore - .08, 'camera follows movement and zooms in as ball speed rises')
  await page.keyboard.up('KeyD')
  await page.waitForTimeout(650)
  const zoomDuringMotion = cam.worldWidth
  await page.keyboard.up('KeyD')
  const zoomedIn = zoomDuringMotion
  await restart()
  await page.waitForTimeout(1200)
  cam = await camera()
  check(cam.worldWidth > zoomedIn + .02, 'camera zooms back out as football slows down')
  let p = await controlled()
  check(p.x > 2.7, 'holding D produces continuous rightward movement')

  await restart()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(80)
  let s = await state()
  check(s.passSelectUid && s.passSelectUid !== (await controlled()).uid, 'a quick F tap opens manual pass target selection')
  const frozenClock = s.timeLeft
  await page.waitForTimeout(500)
  s = await state()
  check(Math.abs(s.timeLeft - frozenClock) < .001, 'match time is frozen while choosing a pass target')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(80)
  s = await state()
  check(s.ball.ownerId !== (await controlled()).uid && (s.ball.ownerId === null || s.logs.some((l) => l.text.includes('传给'))), 'confirming the pass selection releases the ball')
  await restart()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(60)
  await page.keyboard.press('KeyD')
  await page.waitForTimeout(60)
  const cycled = await state()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(60)
  const afterCycle = await state()
  check(cycled.passSelectUid && afterCycle.passSelectUid === null && afterCycle.logs.some((l) => l.text.includes('传给')), 'A/D cycles the pass target before confirming')
  await page.waitForFunction(() => { const s = window.__tacticalGame.state(); return s.phase === 'playing' && !!s.ball.ownerId && s.ball.ownerId.startsWith('home-') }, null, { timeout: 6000 }).catch(() => {})
  s = await state()
  check(!!s.ball.ownerId && s.selectedId === s.ball.ownerId, 'control auto-switches to the home player who receives the ball')
  await restart()
  await page.keyboard.press('KeyF')
  await page.waitForTimeout(50)
  s = await state()
  check(!s.charging && s.ball.ownerId === null && s.ball.shotBy?.startsWith('home-') && Math.hypot(s.ball.vx, s.ball.vy) > 7 && s.logs.some((l) => l.text.includes('射门')), 'a quick R tap immediately fires a full-power shot')

  await restart()
  p = await controlled(); const skillEnergy = p.energy
  await page.keyboard.press('KeyE')
  await page.waitForTimeout(60)
  p = await controlled()
  check(p.boostTimer > 0 && p.skillCooldowns[1] > 0 && p.energy < skillEnergy, 'E activates skill two with energy cost and cooldown')
  await page.waitForTimeout(180)
  await page.keyboard.press('KeyE')
  await page.waitForTimeout(30)
  check((await state()).message.includes('冷却'), 'skill two cannot be retriggered during cooldown')

  await page.evaluate(() => window.__tacticalGame.verifyCarrierDuel(false))
  await page.waitForTimeout(80)
  s = await state()
  check(s.duel?.kind === 'carrier' && s.locked && s.phase === 'playing' && s.duel.stage === 'category', 'own-half collision opens a frozen carrier duel at the category stage')
  check((await duelLabels()).join('|') === '过人|传球|射门', 'attack side chooses a major category first')
  const frozen = { time: s.timeLeft, x: s.ball.x, y: s.ball.y, defenderX: s.players.find((p) => p.uid === s.duel.defenderUid)?.x }
  await page.waitForTimeout(300)
  s = await state()
  check(s.timeLeft === frozen.time && s.ball.x === frozen.x && s.ball.y === frozen.y && s.players.find((p) => p.uid === s.duel.defenderUid)?.x === frozen.defenderX, 'collision duel freezes match time and all positions')
  await page.locator('.duel-actions button', { hasText: '过人' }).click()
  await page.waitForTimeout(80)
  s = await state()
  const dribbleLabels = await duelLabels()
  check(s.duel?.stage === 'move' && dribbleLabels.length === 4 && dribbleLabels.slice(0, 3).join('|') === '挑球技|人球分过速|内扣力' && ['力', '技', '速'].some((tag) => dribbleLabels[3].endsWith(tag)), 'dribble category offers lob split cut and the specialist skill')
  await page.screenshot({ path: join(SHOTS, '02-carrier-duel.png') })
  await page.locator('.duel-actions button', { hasText: '挑球' }).click()
  await page.waitForTimeout(80)
  s = await state()
  check(s.duel === null && !s.locked, 'choosing a branch move resolves the collision duel and resumes play')

  await page.evaluate(() => window.__tacticalGame.verifyCarrierDuel(true))
  await page.waitForTimeout(60)
  check((await state()).duel?.kind === 'carrier', 'opponent-half collision reopens a carrier duel')
  await page.locator('.duel-actions button', { hasText: '传球' }).click()
  await page.waitForTimeout(60)
  check((await duelLabels()).slice(0, 3).join('|') === '直塞技|高传力|贴地速' && (await duelLabels()).at(-1) === '二过一技', 'pass category offers auto through lob ground and one-two moves')
  await page.locator('.duel-actions button', { hasText: '贴地' }).click()
  await page.waitForTimeout(60)
  s = await state()
  check(s.duel === null && s.locked && !!s.passSelectUid, 'carrier duel pass branch opens a frozen manual target selection')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(80)
  s = await state()
  check(s.duel === null && !s.locked && s.logs.some((l) => l.text.includes('贴地')), 'confirming the duel pass target resolves the labelled pass')

  // one-two: pick teammate while frozen, then an automatic give-and-go returns the ball
  await restart()
  await page.evaluate(() => window.__tacticalGame.verifyCarrierDuel(true))
  await page.waitForTimeout(80)
  s = await state()
  check(s.duel?.kind === 'carrier', 'second collision reopens a carrier duel for the one-two test')
  const runnerUid = s.duel.attackerUid
  await page.locator('.duel-actions button', { hasText: '传球' }).click()
  await page.waitForTimeout(60)
  await page.locator('.duel-actions button', { hasText: '二过一' }).click()
  await page.waitForTimeout(100)
  s = await state()
  check(s.duel === null && s.locked && !!s.passSelectUid && s.ball.ownerId === runnerUid, 'one-two branch opens a frozen teammate selection while keeping possession')
  await page.keyboard.press('KeyD')
  await page.waitForTimeout(60)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(100)
  s = await state()
  check(!s.locked && s.duel === null && s.ball.ownerId !== runnerUid, 'confirming the one-two teammate releases the give-and-go pass')
  const scriptedStart = { x: s.players.find((p) => p.uid === runnerUid).x, y: s.players.find((p) => p.uid === runnerUid).y }
  let maxX = scriptedStart.x
  let sawReturn = false
  await page.keyboard.down('KeyA')
  for (let i = 0; i < 30; i++) {
    const snap = await page.evaluate((uid) => {
      const s = window.__tacticalGame.state()
      const r = s.players.find((p) => p.uid === uid)
      return { x: r.x, owner: s.ball.ownerId, seq: window.__tacticalGame.oneTwo() }
    }, runnerUid)
    if (snap.x > maxX) maxX = snap.x
    if (snap.owner === runnerUid && !snap.seq) sawReturn = true
    if (sawReturn && i > 3) break
    await page.waitForTimeout(350)
  }
  await page.keyboard.up('KeyA')
  check(maxX > scriptedStart.x + .3, 'player input is ignored while the one-two run is scripted')
  check(sawReturn, 'one-two returns the ball to the runner beyond the marker')

  await restart()
  await page.evaluate(() => window.__tacticalGame.verifyKeeperDuel())
  await page.waitForTimeout(60)
  s = await state()
  check(s.duel?.kind === 'keeperAttack' && s.duel.stage === 'category' && (await duelLabels()).join('|') === '过人|传球|射门', 'attacking keeper collision opens the same attack categories')
  await page.locator('.duel-actions button', { hasText: '射门' }).click()
  await page.waitForTimeout(60)
  const shotLabels = await duelLabels()
  check(shotLabels.slice(0, 3).join('|') === '重射力|急坠球技|急速球速' && shotLabels.length >= 3, 'shot category offers power drop quick and the specialist shot')
  await page.screenshot({ path: join(SHOTS, '03-keeper-duel.png') })
  await page.locator('.duel-actions button', { hasText: '重射' }).click()
  await page.waitForTimeout(60)
  check((await state()).duel === null, 'keeper attack move resolves immediately')

  await restart()
  await page.evaluate(() => window.__tacticalGame.verifyCarrierDefenseDuel())
  await page.waitForTimeout(60)
  s = await state()
  check(s.duel?.kind === 'carrierDefense' && s.duel.stage === 'category' && (await duelLabels()).join('|') === '争抢|防传', 'defending carrier collision opens the defense categories')
  await page.locator('.duel-actions button', { hasText: '争抢' }).click()
  await page.waitForTimeout(60)
  s = await state()
  const contestLabels = await duelLabels()
  check(s.duel?.stage === 'move' && contestLabels.slice(0, 3).join('|') === '铲球力|勾球技|滑球速', 'contest category offers power skill and speed tackles')
  await page.locator('.duel-actions button', { hasText: '勾球' }).click()
  await page.waitForTimeout(60)
  check((await state()).duel === null, 'defense move resolves the carrier defense duel')

  await page.evaluate(() => window.__tacticalGame.verifyKeeperDefenseDuel())
  await page.waitForTimeout(60)
  s = await state()
  check(s.duel?.kind === 'keeperDefense' && (await duelLabels()).join('|') === '防过人|防射门', 'defensive keeper collision opens anti-dribble and anti-shot choices')
  await page.locator('.duel-actions button').nth(0).click()
  await page.waitForTimeout(60)
  check((await state()).duel === null, 'defensive keeper choice resolves immediately')

  await page.evaluate(() => window.__tacticalGame.verifyShotDuel())
  await page.waitForTimeout(80)
  s = await state()
  check(s.duel?.kind === 'shot' && s.locked && (await duelLabels()).join('|') === '扑球|接球', 'a clear shooting lane opens goalkeeper dive or catch choices')
  const frozenShot = { time: s.timeLeft, x: s.ball.x, y: s.ball.y }
  await page.waitForTimeout(250)
  s = await state()
  check(s.timeLeft === frozenShot.time && s.ball.x === frozenShot.x && s.ball.y === frozenShot.y, 'goalkeeper duel freezes the moving football')
  await page.screenshot({ path: join(SHOTS, '04-goalkeeper-duel.png') })
  await page.locator('.duel-actions button').nth(0).click()
  await page.waitForTimeout(80)
  s = await state()
  check(s.duel === null && !s.locked, 'goalkeeper choice resolves and play resumes')

  await restart()
  await page.keyboard.down('KeyD'); await page.waitForTimeout(160)
  await page.keyboard.press('Escape')
  await page.keyboard.up('KeyD')
  s = await state(); p = await controlled()
  const paused = { time: s.timeLeft, x: p.x, y: p.y }
  await page.waitForTimeout(300)
  s = await state(); p = await controlled()
  check(s.phase === 'paused' && s.timeLeft === paused.time && p.x === paused.x && p.y === paused.y, 'Escape still freezes the dynamic match outside decision duels')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  check((await state()).phase === 'playing' && (await state()).timeLeft < paused.time, 'Escape resumes real-time play')
  const oldMute = (await state()).muted
  await page.keyboard.press('KeyM')
  check((await state()).muted !== oldMute, 'M toggles persistent mute setting')
  await page.keyboard.press('KeyM')

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '重新开赛' }).click()
  await waitPlaying()
  s = await state()
  check(s.homeScore === 0 && s.awayScore === 0 && s.duel === null && s.timeLeft > 5300, 'restart clears score clock and decision state (90-minute match)')
  await page.waitForTimeout(1200)
  await page.screenshot({ path: join(SHOTS, '05-dynamic-gameplay.png') })

  const frameTiming = await page.evaluate(() => new Promise((resolve) => {
    const samples = []; let last = performance.now()
    const frame = (now) => { samples.push(now - last); last = now; if (samples.length < 120) requestAnimationFrame(frame); else resolve({ averageMs: samples.reduce((a, b) => a + b, 0) / samples.length, frames: samples.length }) }
    requestAnimationFrame(frame)
  }))
  const renderProbe = await camera()
  console.log(`FRAME: ${frameTiming.averageMs.toFixed(2)} ms scheduled over ${frameTiming.frames} frames; DRAW: ${renderProbe.renderMs.toFixed(2)} ms (headless Chromium)`)
  check(frameTiming.averageMs < 100, 'headless frame scheduler remains active during live match')
  check(renderProbe.renderMs < 16.7, 'dynamic scene drawing stays within the 60fps frame budget')

  await page.setViewportSize({ width: 1280, height: 720 })
  await page.waitForTimeout(220)
  const mediumBox = await page.locator('#game-canvas').boundingBox()
  check(mediumBox.width === 1280 && mediumBox.height === 650, 'dynamic pitch resizes to fill 1280×720 viewport')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(260)
  check(await page.locator('#game-canvas').isVisible() && await page.locator('.move-pad').isVisible(), 'mobile layout keeps dynamic pitch and movement controls visible')
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'mobile HUD has no horizontal overflow')
  await restart()
  p = await controlled(); const before = { x: p.x, y: p.y }, mobilePlayerId = p.uid
  const rightButton = await page.locator('.joystick').boundingBox()
  await page.mouse.move(rightButton.x + rightButton.width / 2, rightButton.y + rightButton.height / 2)
  await page.mouse.down()
  await page.mouse.move(rightButton.x + rightButton.width / 2 + 42, rightButton.y + rightButton.height / 2, { steps: 4 })
  await page.waitForTimeout(330)
  await page.mouse.up()
  p = (await state()).players.find((player) => player.uid === mobilePlayerId)
  check(p.x > before.x + .25, 'mobile virtual joystick supports held continuous movement')
  await page.screenshot({ path: join(SHOTS, '06-mobile.png'), fullPage: true })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(200)

  // keeper is a normal squad member: Tab can select them and keeper control sticks
  await restart()
  await page.waitForTimeout(200)
  let keeperSelected = false
  for (let i = 0; i < 8 && !keeperSelected; i++) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(120)
    const sel = await page.evaluate(() => {
      const s = window.__tacticalGame.state()
      return s.players.find((p) => p.uid === s.selectedId)?.isKeeper
    })
    keeperSelected = !!sel
  }
  check(keeperSelected, 'Tab cycling can select the goalkeeper as a normal player')
  s = await state()
  const keeperUid = s.players.find((p) => p.uid === s.selectedId).uid
  const keeperPos = { x: s.players.find((p) => p.uid === keeperUid).x, y: s.players.find((p) => p.uid === keeperUid).y }
  await page.keyboard.down('KeyW'); await page.waitForTimeout(300); await page.keyboard.up('KeyW')
  s = await state()
  const kp2 = s.players.find((p) => p.uid === keeperUid)
  check(kp2.x !== keeperPos.x || kp2.y !== keeperPos.y, 'selected goalkeeper responds to player movement input')

  await page.evaluate(() => window.__tacticalGame.verifyKeeperControl())
  await page.waitForTimeout(200)
  s = await state()
  check(s.selectedId === keeperUid && s.ball.ownerId === keeperUid, 'goalkeeper receiving the ball is auto-selected for control')
  await restart()
  await waitPlaying()
  check((await state()).ball.ownerId?.startsWith('home-'), 'restart returns kickoff possession to a home player cleanly')

  await page.evaluate(() => window.__tacticalGame.verifyFinish('home'))
  check((await state()).phase === 'gameover' && (await state()).winner === 'home', 'victory result state renders')
  await page.screenshot({ path: join(SHOTS, '07-victory.png') })
  await page.getByRole('button', { name: '再战一场' }).click()
  await waitPlaying()
  check((await state()).homeScore === 0 && (await state()).awayScore === 0, 'play again starts a clean match')
  await page.evaluate(() => window.__tacticalGame.verifyFinish('away'))
  check((await state()).phase === 'gameover' && (await state()).winner === 'away', 'defeat result state renders')
  await page.getByRole('button', { name: '调整阵容' }).click()
  check((await state()).phase === 'roster', 'result screen returns to roster')
  await page.keyboard.press('Space')
  await waitPlaying()
  check((await state()).phase === 'playing', 'Space also starts a match from roster')

  // —— 每日挑战 / 赛季闯关 / 徽章墙 / 养成材料 ——
  const store = (key) => page.evaluate((k) => JSON.parse(localStorage.getItem('game.' + k) ?? 'null'), key)
  await page.evaluate(() => window.__tacticalGame.command({ type: 'menu' }))
  await page.waitForTimeout(80)
  check(await page.locator('.menu-challenges button').count() === 3, 'main menu offers daily challenge, season mode and badge wall entries')
  check((await page.locator('.menu-challenges button').first().innerText()).includes('每日挑战'), 'daily challenge entry is labelled')

  await page.locator('.menu-challenges button').nth(1).click()
  await page.waitForTimeout(120)
  check(await page.locator('.season-level').count() === 10, 'season mode lists ten levels')
  check(await page.locator('.season-level.playable').count() === 1 && await page.locator('.season-level.locked').count() === 9, 'only the first season level is playable at the start')
  await page.screenshot({ path: join(SHOTS, '08-season.png') })
  await page.locator('.season-level.playable').click()
  await waitPlaying()
  s = await state()
  check(s.challenge?.mode === 'season' && s.challenge.level === 1, 'season level one starts a challenge match')
  const awayBoosted = s.players.some((p) => p.team === 'away' && p.definitionId === 'wangs' && p.shoot > 374)
  check(awayBoosted, 'season challenge boosts opponent stats')
  await page.evaluate(() => window.__tacticalGame.verifyFinish('home'))
  await page.waitForTimeout(150)
  check((await store('seasonProgress')) === 1, 'winning a season level persists progress')
  check(((await store('badges')) ?? []).includes('first-win'), 'victory unlocks the first-win badge')
  check((await store('inventory'))?.skill >= 2, 'challenge victory grants growth materials')
  await page.locator('.text-button', { hasText: '返回主页' }).click()
  await page.waitForTimeout(80)

  await page.locator('.menu-challenges button').nth(2).click()
  await page.waitForTimeout(120)
  check(await page.locator('.badge-grid .badge').count() === 9 && await page.locator('.badge-grid .badge.on').count() >= 1, 'badge wall renders nine badges with unlocked ones highlighted')
  await page.screenshot({ path: join(SHOTS, '09-badges.png') })
  await page.locator('.badge-modal .detail-head .icon-button').click()
  await page.waitForTimeout(80)

  await page.evaluate(() => window.__tacticalGame.command({ type: 'challenge', mode: 'daily', level: 0 }))
  await waitPlaying()
  check((await state()).challenge?.mode === 'daily', 'daily challenge starts a boosted match')
  await page.evaluate(() => window.__tacticalGame.verifyFinish('home'))
  await page.waitForTimeout(150)
  check((await store('dailyClaim')) !== null, 'daily challenge completion is recorded')
  await page.evaluate(() => window.__tacticalGame.command({ type: 'menu' }))
  await page.waitForTimeout(100)
  check((await page.locator('.menu-challenges button').first().isDisabled()), 'daily challenge cannot be repeated on the same day')

  check(errors.length === 0, `zero console errors and 404s${errors.length ? `: ${errors[0]}` : ''}`)
  console.log(`VERIFY OK: ${checks.length} interaction/render checks passed`)
} catch (error) {
  console.error(error)
  if (errors.length) console.error(errors.join('\n'))
  await page.screenshot({ path: join(SHOTS, 'failure.png'), fullPage: true }).catch(() => {})
  process.exitCode = 1
} finally {
  await browser.close(); server.close()
}

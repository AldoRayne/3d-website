<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { boot, fetchWorld } from '@/api'
// AI-NAVIGATOR-OFF import type { CameraTransition, Layout, NavigatorCommand, NavigatorContext, WorldObject } from '@/types'
import type { CameraTransition, Layout, WorldObject } from '@/types'
import { isEditableTarget, isWebGLAvailable, WorldScene, type StandLayout } from '@/world/WorldScene'
import { STAND_SLUG } from '@/world/stand'
import { QUALITY_LABELS, readQuality, saveQuality, type Quality, type Tier } from '@/world/quality'
import { CONTROL_LABELS, readControls, saveControls, type ControlMode } from '@/world/controls'
import { authConfig, currentUser, fetchIslands, inviteLink, logout, renewInviteLink, resetAvatar, resetLayout, saveAvatar, saveLayout, setIslandOpen, type IslandsResponse } from '@/auth'
import { avatarDiff, resolveAvatar, sameAvatar, type Avatar } from '@/world/avatar'
import { Presence, type PeerState } from '@/presence'
import { applyLayout, layoutDiff } from '@/world/layout'
import type { Placement, PlacementProblem } from '@/world/WorldModel'
import IslandToolbar from '@/components/IslandToolbar.vue'
import IslandGuide from '@/components/IslandGuide.vue'
import IslandDirectory from '@/components/IslandDirectory.vue'
import AvatarEditor from '@/components/AvatarEditor.vue'
import ObjectList from '@/components/ObjectList.vue'
import DoorCard from '@/components/DoorCard.vue'
import StandCard from '@/components/StandCard.vue'
import GuestBook from '@/components/GuestBook.vue'
import GuestBookPage from '@/components/GuestBookPage.vue'
// AI-NAVIGATOR-OFF import NavigatorChat from '@/components/NavigatorChat.vue'
import ReadingHud from '@/components/ReadingHud.vue'
// AI-NAVIGATOR-OFF import VoiceDock from '@/components/VoiceDock.vue'
// AI-NAVIGATOR-OFF import { announce, canListen, disposeVoice, isEcho, onPhrase, readAloud, stopVoice, voiceHold, voiceReplies } from '@/voice-control'
// AI-NAVIGATOR-OFF import { changeVolume } from '@/voice'
// AI-NAVIGATOR-OFF import { bestMatch, createCommandSet, type CommandResult } from '@/commands'
// AI-NAVIGATOR-OFF import { movementCommands } from '@/movement-commands'
// AI-NAVIGATOR-OFF import { voiceCommands } from '@/voice-commands'

const LAST_DOOR_KEY = 'dw-last-door'

type BookPage = 'island' | 'avatar' | 'islands'

const stage = ref<HTMLElement | null>(null)
// AI-NAVIGATOR-OFF const chat = ref<InstanceType<typeof NavigatorChat> | null>(null)
const scene = shallowRef<WorldScene | null>(null)
const objects = ref<WorldObject[]>([])
const siteName = ref(boot.siteName)
const homeUrl = ref(boot.homeUrl)
// AI-NAVIGATOR-OFF const aiProvider = ref(boot.ai)
const loading = ref(true)
const error = ref('')
const webgl = isWebGLAvailable()
const quality = ref<Quality>(readQuality())
const qualityTier = ref<Tier | null>(null)

function qualityLabel(key: Quality) {
  return key === 'auto' && qualityTier.value ? `${QUALITY_LABELS.auto} · ${QUALITY_LABELS[qualityTier.value].toLowerCase()}` : QUALITY_LABELS[key]
}

function onQualityChange() {
  saveQuality(quality.value)
  scene.value?.setQuality(quality.value)
}
const touch = window.matchMedia('(pointer: coarse)').matches
const controls = ref<ControlMode>(touch ? 'drag' : readControls())

const CONTROL_HINTS: Record<ControlMode, string> = {
  drag: '↑ ↓ ← → або WASD — йти, затисніть мишу й ведіть — повертати камеру й персонажа. Біля дверей натисніть Enter.',
  lock: 'Клацніть по світу — миша керуватиме камерою. WASD — йти, клік по будинку в прицілі — відкрити, Esc — звільнити курсор.',
}

function onControlsChange() {
  saveControls(controls.value)
  scene.value?.setControls(controls.value)
  showHint(CONTROL_HINTS[controls.value], 7000)
}
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const zone = ref<string | null>(null)
const entering = ref<string | null>(null)
const opening = ref(false)
const sceneMoving = ref(false)
const side = ref<HTMLElement | null>(null)
const reservedRight = ref(0)
const SIDE_BREAKPOINT = 900
const SIDE_GAP = 16

function reserveSide() {
  const element = side.value
  const reserved = element && window.innerWidth > SIDE_BREAKPOINT ? window.innerWidth - element.getBoundingClientRect().left + SIDE_GAP : 0
  reservedRight.value = Math.round(reserved)
  scene.value?.setReservedRight(reserved)
}

watch([side, scene], reserveSide, { flush: 'post' })
const hint = ref('')
const reading = ref<{ url: string; title: string; slug: string | null } | null>(null)
const atStand = ref(false)
const bookOpen = ref(false)
const standLayout = ref<StandLayout | null>(null)
const radius = ref(24)
const layout = ref<Layout>(currentUser.value?.layout ?? {})
const islandShown = ref(false)
const islandOpening = ref(false)
const islandClosing = ref(false)
const islandMode = ref<'top' | 'angled'>('top')
const islandSelected = ref<string | null>(null)
const islandProblem = ref('')
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const bookPage = ref<BookPage>('island')
const avatarShown = ref(false)
const directoryShown = ref(false)
const directory = ref<IslandsResponse | null>(null)
const directoryFailed = ref(false)
const directoryToggling = ref(false)
const pageTurning = ref(false)
const avatar = ref<Avatar>(resolveAvatar(currentUser.value?.avatar))
const avatarStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
let worldDirty = false
let saveTimer = 0
let pendingSave: Promise<void> | null = null
let avatarTimer = 0
let pendingAvatar: Promise<void> | null = null
let hintTimer = 0

const visit = boot.visit ?? null
let visitLayout: Layout = visit && !Array.isArray(visit.layout) ? visit.layout : {}
const worldAvatar = () => (visit?.kind === 'admin' ? resolveAvatar(visit.avatar) : avatar.value)
const memberPage = computed(() => islandShown.value || avatarShown.value)
const bookPageShown = computed(() => memberPage.value || directoryShown.value)
const pageStatus = computed(() => (bookPage.value === 'avatar' ? avatarStatus.value : bookPage.value === 'islands' ? 'idle' : saveStatus.value))
const worldObjects = () =>
  visit
    ? applyLayout(objects.value, visitLayout, radius.value)
    : currentUser.value
      ? applyLayout(objects.value, layout.value, radius.value)
      : objects.value
const PROBLEMS: Record<Exclude<PlacementProblem, null>, string> = {
  outside: 'Тут край острова',
  overlap: 'Будинки не можуть стояти впритул',
  'door-blocked': 'Двері впираються в інший будинок',
  'blocks-door': 'Так буде закрито чужі двері',
}
const bySlug = (slug: string | null) => objects.value.find((object) => object.slug === slug) ?? null
const zoneObject = computed(() => (entering.value || reading.value || bookOpen.value ? null : bySlug(zone.value)))
const showStandCard = computed(() => atStand.value && !zoneObject.value && !entering.value && !reading.value && !bookOpen.value)
const samePath = (a: string, b: string) => new URL(a, window.location.href).pathname === new URL(b, window.location.href).pathname
const byUrl = (url: string) => objects.value.find((object) => object.url && samePath(object.url, url)) ?? null
const worldQuery = () => {
  const params = new URLSearchParams(window.location.search)
  const keep = new URLSearchParams()
  for (const key of ['visit', 'island']) {
    const value = params.get(key)
    if (value) {
      keep.set(key, value)
    }
  }
  return keep.toString()
}
const worldHref = () => {
  const query = worldQuery()
  return query ? `${window.location.pathname}?${query}` : window.location.pathname
}
const readHref = (url: string) => {
  const query = worldQuery()
  return `${window.location.pathname}?${query ? `${query}&` : ''}read=${encodeURIComponent(new URL(url, window.location.href).pathname)}`
}

function storage(action: (store: Storage) => void) {
  try {
    action(window.sessionStorage)
  } catch {
    return
  }
}

function showHint(text: string, duration = 2600) {
  hint.value = text
  window.clearTimeout(hintTimer)
  hintTimer = window.setTimeout(() => (hint.value = ''), duration)
}

async function enter(slug: string) {
  const object = bySlug(slug)
  if (!object || !scene.value || entering.value) {
    return
  }
  if (!object.url) {
    showHint(`«${object.title}» поки зачинена`)
    return
  }
  const url = object.url
  entering.value = slug
  hint.value = ''
  storage((store) => store.setItem(LAST_DOOR_KEY, slug))
  const result = await scene.value.enter(slug, url)
  if (result === 'navigate') {
    window.location.assign(url)
    return
  }
  entering.value = null
  if (result === 'read') {
    reading.value = { url, title: scene.value.readingTitle || object.title, slug }
    window.history.pushState({ read: url }, '', readHref(url))
  }
}

async function openReading(url: string, push: boolean) {
  if (!scene.value) {
    return
  }
  const object = byUrl(url)
  const slug = object?.slug ?? reading.value?.slug ?? null
  if (push) {
    window.history.pushState({ read: url }, '', readHref(url))
  }
  const ok = await scene.value.readUrl(url, object?.color ?? '#3498db', reading.value ? null : slug)
  if (!ok) {
    window.location.assign(url)
    return
  }
  reading.value = { url, title: scene.value.readingTitle || object?.title || '', slug }
}

function exitReading(push = true) {
  if (!reading.value) {
    return
  }
  scene.value?.exitReading(reading.value.slug)
  reading.value = null
  entering.value = null
  if (push) {
    window.history.pushState({}, '', worldHref())
  }
}

function onLink(href: string) {
  const target = new URL(href, window.location.href)
  const internal =
    target.origin === window.location.origin &&
    !/^\/(wp|wp-admin|wp-login\.php|wp-json)(\/|$)/.test(target.pathname) &&
    !/\.[a-z0-9]{2,5}$/i.test(target.pathname)
  if (!internal) {
    window.open(target.href, '_blank', 'noopener')
    return
  }
  if (samePath(target.href, window.location.href)) {
    exitReading()
    return
  }
  if (reading.value && samePath(target.href, reading.value.url)) {
    if (target.hash) {
      scene.value?.flyToAnchor(decodeURIComponent(target.hash.slice(1)))
    }
    return
  }
  void openReading(target.href, true)
}

function openRegularPage() {
  if (reading.value) {
    window.location.assign(reading.value.url)
  }
}

function readParam() {
  const path = new URLSearchParams(window.location.search).get('read')
  return path ? new URL(path, window.location.origin).href : null
}

function onPopState() {
  const url = readParam()
  if (url) {
    if (!reading.value || !samePath(reading.value.url, url)) {
      void openReading(url, false)
    }
  } else if (reading.value) {
    exitReading(false)
  }
}

async function openBook() {
  if (!scene.value || bookOpen.value || entering.value || reading.value) {
    return
  }
  if (visit) {
    showHint(visit.kind === 'invite' ? 'У гостях книга недоступна' : 'У гостьовому перегляді книга недоступна')
    return
  }
  hint.value = ''
  bookOpen.value = true
  const opened = await scene.value.openStand()
  if (!opened && !scene.value.standOpen) {
    bookOpen.value = false
    return
  }
  if (opened && currentUser.value) {
    await showIsland(false)
  }
}

async function showIsland(turn: boolean) {
  if (!scene.value || !bookOpen.value) {
    return
  }
  islandSelected.value = null
  islandProblem.value = ''
  saveStatus.value = 'idle'
  islandMode.value = 'top'
  bookPage.value = 'island'
  islandOpening.value = true
  const shown = await scene.value.showIsland(worldObjects(), radius.value, turn)
  islandOpening.value = false
  if (shown) {
    islandShown.value = true
  }
}

async function showAvatarPage() {
  if (!scene.value || !bookOpen.value) {
    return
  }
  avatarStatus.value = 'idle'
  bookPage.value = 'avatar'
  islandOpening.value = true
  const shown = await scene.value.showAvatar(avatar.value)
  islandOpening.value = false
  if (shown) {
    avatarShown.value = true
  }
}

async function showDirectory() {
  if (!scene.value || !bookOpen.value) {
    return
  }
  bookPage.value = 'islands'
  void loadDirectory()
  islandOpening.value = true
  const shown = await scene.value.showBlankPage()
  islandOpening.value = false
  if (shown) {
    directoryShown.value = true
  }
}

async function loadDirectory() {
  directoryFailed.value = false
  try {
    directory.value = await fetchIslands()
  } catch {
    directoryFailed.value = true
  }
}

async function toggleIslandOpen(open: boolean) {
  if (!directory.value || directoryToggling.value) {
    return
  }
  directoryToggling.value = true
  try {
    directory.value = { ...directory.value, open: await setIslandOpen(open) }
    showHint(open ? 'Ваш острів тепер відкритий для всіх' : 'Ваш острів знову лише за запрошенням')
  } catch {
    showHint('Не вдалося змінити доступ до острова')
  } finally {
    directoryToggling.value = false
  }
}

async function visitIsland(url: string) {
  await flushPending()
  window.location.assign(url)
}

async function switchPage(page: BookPage) {
  if (page === bookPage.value || pageTurning.value || !bookPageShown.value) {
    return
  }
  const from = bookPage.value
  pageTurning.value = true
  islandShown.value = false
  avatarShown.value = false
  directoryShown.value = false
  islandSelected.value = null
  islandProblem.value = ''
  try {
    await (page === 'avatar' ? showAvatarPage() : page === 'islands' ? showDirectory() : showIsland(from === 'islands'))
  } finally {
    pageTurning.value = false
  }
}

function onAvatarChange(next: Avatar) {
  avatar.value = next
  scene.value?.updateAvatar(next)
  scene.value?.setPlayerAvatar(next)
  avatarStatus.value = 'saving'
  window.clearTimeout(avatarTimer)
  avatarTimer = window.setTimeout(() => void flushAvatar(), 500)
}

function flushAvatar() {
  window.clearTimeout(avatarTimer)
  const snapshot = avatar.value
  pendingAvatar = saveAvatar(snapshot)
    .then((saved) => {
      if (avatar.value === snapshot) {
        avatarStatus.value = 'saved'
      }
      if (currentUser.value) {
        currentUser.value = { ...currentUser.value, avatar: saved }
      }
    })
    .catch(() => {
      avatarStatus.value = 'error'
    })
    .finally(() => {
      pendingAvatar = null
    })
  return pendingAvatar
}

async function resetCharacter() {
  window.clearTimeout(avatarTimer)
  avatarStatus.value = 'saving'
  try {
    const next = await resetAvatar()
    avatar.value = next
    scene.value?.updateAvatar(next)
    scene.value?.setPlayerAvatar(next)
    if (currentUser.value) {
      currentUser.value = { ...currentUser.value, avatar: next }
    }
    avatarStatus.value = 'saved'
  } catch {
    avatarStatus.value = 'error'
  }
}

function resetPage() {
  void (bookPage.value === 'avatar' ? resetCharacter() : resetIsland())
}

function flushPending() {
  return Promise.all([
    saveStatus.value === 'saving' ? flushSave() : null,
    avatarStatus.value === 'saving' ? flushAvatar() : null,
  ])
}

let signedInTimer = 0

watch(currentUser, (user, previous) => {
  if (user?.id === previous?.id) {
    return
  }
  layout.value = user?.layout ?? {}
  worldDirty = true
  const next = resolveAvatar(user?.avatar)
  if (!sameAvatar(next, avatar.value)) {
    avatar.value = next
    scene.value?.setPlayerAvatar(next)
  }
  if (user && !previous && bookOpen.value) {
    window.clearTimeout(signedInTimer)
    signedInTimer = window.setTimeout(() => void showIsland(true), 1300)
  }
})

function onIslandChange(placements: Map<string, Placement>) {
  layout.value = layoutDiff(objects.value, placements)
  worldDirty = true
  saveStatus.value = 'saving'
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void flushSave(), 500)
}

function flushSave() {
  window.clearTimeout(saveTimer)
  const snapshot = layout.value
  pendingSave = saveLayout(snapshot)
    .then(() => {
      if (layout.value === snapshot) {
        saveStatus.value = 'saved'
      }
      if (currentUser.value) {
        currentUser.value = { ...currentUser.value, layout: snapshot }
      }
    })
    .catch(() => {
      saveStatus.value = 'error'
    })
    .finally(() => {
      pendingSave = null
    })
  return pendingSave
}

async function resetIsland() {
  window.clearTimeout(saveTimer)
  saveStatus.value = 'saving'
  try {
    layout.value = await resetLayout()
    if (currentUser.value) {
      currentUser.value = { ...currentUser.value, layout: layout.value }
    }
    scene.value?.updateIsland(worldObjects(), radius.value)
    islandSelected.value = null
    worldDirty = true
    saveStatus.value = 'saved'
  } catch {
    saveStatus.value = 'error'
  }
}

function setIslandMode(mode: 'top' | 'angled') {
  islandMode.value = mode
  scene.value?.setIslandMode(mode)
}

function rotateIsland() {
  scene.value?.rotateIsland()
}

async function signOutFromIsland() {
  await flushPending()
  islandClosing.value = true
  islandShown.value = false
  avatarShown.value = false
  directoryShown.value = false
  bookPage.value = 'island'
  await scene.value?.hidePage()
  try {
    await logout()
  } catch {
    showHint('Не вдалося вийти. Спробуйте ще раз.')
  } finally {
    islandClosing.value = false
  }
}

async function closeBook() {
  window.clearTimeout(signedInTimer)
  if (!scene.value || !bookOpen.value) {
    return
  }
  void flushPending()
  standLayout.value = null
  islandShown.value = false
  avatarShown.value = false
  directoryShown.value = false
  bookPage.value = 'island'
  islandOpening.value = false
  islandSelected.value = null
  islandProblem.value = ''
  await scene.value.closeStand()
  if (!scene.value.standOpen) {
    bookOpen.value = false
    if (worldDirty) {
      buildWorld()
    }
  }
}

function onObjectClick(slug: string) {
  if (slug === STAND_SLUG) {
    if (atStand.value) {
      void openBook()
    } else {
      showHint('Підійдіть ближче до книги гостей')
    }
    return
  }
  if (zone.value === slug) {
    void enter(slug)
    return
  }
  const object = bySlug(slug)
  if (object) {
    showHint(`Підійдіть до дверей «${object.title}»`)
  }
}

function onZoneChange(slug: string | null) {
  zone.value = slug
}

function walkTo(slug: string, transition: CameraTransition = 'fly') {
  return scene.value?.walkTo(slug, transition)
}

/* AI-NAVIGATOR-OFF
const navigatorContext = computed<NavigatorContext>(() => ({
  screen: entering.value || opening.value ? 'entering' : reading.value ? 'reading' : bookOpen.value ? 'book' : 'world',
  bookPage: bookOpen.value ? (memberPage.value || pageTurning.value ? bookPage.value : 'guest') : null,
  signedIn: Boolean(currentUser.value),
  visiting: Boolean(visit),
  near: zone.value ?? (atStand.value ? STAND_SLUG : null),
  reading: reading.value?.title ?? null,
  selected: islandSelected.value,
}))

function contextForNavigator(): NavigatorContext {
  return { ...navigatorContext.value, actions: commands.actions(navigatorContext.value) }
}

async function leaveScreens() {
  if (reading.value) {
    exitReading()
  }
  if (bookOpen.value) {
    await closeBook()
  }
}

let stops = 0
const STOPPED = 'Зупинено.'

async function ensureBook(): Promise<string | null> {
  const run = stops
  if (visit) {
    return 'У гостьовому перегляді книга недоступна.'
  }
  if (reading.value) {
    exitReading()
  }
  if (!bookOpen.value) {
    if (!atStand.value && !(await walkTo(STAND_SLUG))) {
      return run === stops ? 'Не вдалося дійти до книги.' : STOPPED
    }
    if (run !== stops) {
      return STOPPED
    }
    await openBook()
    if (!bookOpen.value) {
      return 'Не вдалося відкрити книгу.'
    }
  }
  return null
}

async function signOut() {
  if (memberPage.value) {
    await signOutFromIsland()
  } else {
    await flushPending()
    await logout()
  }
}

const commands = createCommandSet([
  ...voiceCommands({
    scene: () => scene.value,
    objects: () => objects.value,
    homeUrl: () => homeUrl.value,
    visitReturnUrl: visit?.returnUrl ?? null,
    registrationOpen: authConfig.registrationOpen,
    animating: () => Boolean(entering.value) || (bookOpen.value && !standLayout.value) || pageTurning.value || islandOpening.value,
    hurry: () => scene.value?.hurry(),
    overview: () => scene.value?.overview(),
    enter,
    leaveScreens,
    exitReading: () => exitReading(),
    openRegularPage,
    openLink: onLink,
    openBook,
    closeBook,
    ensureBook,
    switchPage,
    islandMode: () => islandMode.value,
    setIslandMode,
    resetIsland,
    resetCharacter,
    signOut,
    avatar: () => avatar.value,
    setAvatar: onAvatarChange,
    setChatOpen: (open) => chat.value?.setOpen(open),
    stopVoice: () => stopVoice(),
    setReplies: (on) => (voiceReplies.value = on),
    hints: (context) => commands.hints(context),
    lastReply: () => chat.value?.lastAnswer() ?? null,
    again: (context) => commands.again(context),
    lastAction: () => commands.lastId(),
    cancel: () => stops++,
    runById: (id, context) => commands.runById(id, context, {}),
    readAloud,
    changeVolume,
    go: async (slug, action) => {
      const result = await runCommand({ action, target: slug, camera: { transition: 'fly' } })
      if (!result) {
        return { fail: 'Не вдалося це виконати.' }
      }
      return result.ok ? result.text : { fail: result.text }
    },
  }),
  ...movementCommands(
    () => scene.value,
    () => scene.value?.overview(),
    reducedMotion,
  ),
])

function settled(timeout = 15000) {
  return new Promise<boolean>((resolve) => {
    if (!entering.value && !opening.value) {
      resolve(true)
      return
    }
    const timer = window.setTimeout(() => {
      stop()
      resolve(false)
    }, timeout)
    const stop = watch([entering, opening], ([value, walking]) => {
      if (!value && !walking) {
        window.clearTimeout(timer)
        stop()
        resolve(true)
      }
    })
  })
}

function runLocal(text: string) {
  return commands.run(text, navigatorContext.value)
}

function runUrgent(text: string) {
  return commands.urgent(text, navigatorContext.value)
}

const holdReason = computed(() => {
  if (entering.value || opening.value) {
    return 'Зачекайте, ще йде перехід. Можна сказати «швидше» або «стоп».'
  }
  if (sceneMoving.value) {
    return 'Ще виконую попередню команду. Зачекайте або скажіть «стоп».'
  }
  return null
})

watch(holdReason, (reason) => (voiceHold.value = Boolean(reason)), { immediate: true })

function transitionRunning() {
  return holdReason.value
}

function namesBuilding(text: string) {
  return Boolean(bestMatch(text, objects.value, (object) => [object.title, object.page_title, ...object.keywords], 60))
}

async function runCommand(command: NavigatorCommand): Promise<CommandResult | null> {
  const { action, target } = command
  if (action === 'none') {
    return null
  }
  if ((entering.value || opening.value) && !commands.isTransition(action)) {
    await settled()
  }
  if (action !== 'navigate' && action !== 'open') {
    return (
      (await commands.runById(action, navigatorContext.value, { target, value: command.value || null, amount: command.amount || null })) ?? {
        ok: false,
        text: 'Цього я поки не вмію.',
      }
    )
  }
  if (entering.value) {
    return { ok: false, text: 'Зачекайте, ще йде перехід.' }
  }
  if (!target) {
    return null
  }
  const run = stops
  const stopped = { ok: false, text: STOPPED }
  if (target === STAND_SLUG) {
    if (action === 'open') {
      const failure = await ensureBook()
      return failure ? { ok: false, text: failure } : { ok: true, text: 'Відкриваю книгу.' }
    }
    await leaveScreens()
    if (run !== stops) {
      return stopped
    }
  }
  const object = bySlug(target)
  const done = { ok: true, text: object ? (action === 'open' ? `Відкриваю «${object.title}».` : `Іду до «${object.title}».`) : 'Іду.' }
  if (action === 'open' && object && !object.url) {
    await leaveScreens()
    if (run !== stops) {
      return stopped
    }
    void walkTo(target, command.camera.transition)
    return { ok: false, text: `«${object.title}» поки зачинена, тож лише відведу до дверей.` }
  }
  if (action === 'open' && object?.url && reading.value) {
    await openReading(object.url, true)
    return done
  }
  await leaveScreens()
  if (run !== stops) {
    return stopped
  }
  const walk = walkTo(target, command.camera.transition) ?? Promise.resolve(false)
  const started = await Promise.race([walk, new Promise<boolean>((resolve) => window.setTimeout(() => resolve(true), 150))])
  if (!started) {
    return { ok: false, text: 'Не знайшов дороги туди.' }
  }
  if (action === 'open' && object) {
    opening.value = true
    void walk.then((arrived) => {
      if (arrived) {
        void enter(object.slug)
      }
      opening.value = false
    })
  }
  return done
}
AI-NAVIGATOR-OFF */

function restoreAtDoor(slug: string | null) {
  entering.value = null
  if (slug && bySlug(slug)) {
    scene.value?.placeAtDoor(slug)
  }
}

function onPageShow(event: PageTransitionEvent) {
  if (event.persisted && entering.value) {
    restoreAtDoor(entering.value)
  }
}

function onKeydown(event: KeyboardEvent) {
  if ((event.key === 'r' || event.key === 'R' || event.key === 'к' || event.key === 'К') && islandShown.value && !isEditableTarget(event.target)) {
    event.preventDefault()
    rotateIsland()
    return
  }
  if (event.key === 'Escape' && bookOpen.value) {
    event.preventDefault()
    void closeBook()
    return
  }
  if (event.key === 'Escape' && reading.value && !isEditableTarget(event.target)) {
    event.preventDefault()
    exitReading()
    return
  }
  if (event.key !== 'Enter' || event.repeat || isEditableTarget(event.target)) {
    return
  }
  if ((event.target as HTMLElement | null)?.closest('button, a, [role="button"]')) {
    return
  }
  if (entering.value || (bookOpen.value && !standLayout.value)) {
    event.preventDefault()
    scene.value?.hurry()
    return
  }
  if (bookOpen.value) {
    return
  }
  if (atStand.value && !zone.value) {
    event.preventDefault()
    void openBook()
    return
  }
  if (zone.value) {
    event.preventDefault()
    void enter(zone.value)
  }
}

const realtime = Boolean(boot.realtime) && webgl
const PRESENCE_INTERVAL = 100
const PRESENCE_HEARTBEAT = 3000
const peerCount = ref(0)
let presence: Presence | null = null
let presenceTimer = 0
let sentState: PeerState | null = null
let sentAt = 0
let pendingHostLayout: Layout | null = null

const worldRoom = () => (visit ? `island:${visit.id}` : currentUser.value ? `island:${currentUser.value.id}` : 'public')

function layoutKey(value: Layout) {
  return JSON.stringify(
    Object.keys(value)
      .sort()
      .map((slug) => [slug, value[slug].x, value[slug].z, value[slug].door]),
  )
}

function buildWorld() {
  if (!scene.value) {
    return
  }
  worldDirty = false
  scene.value.setObjects(worldObjects(), radius.value)
  if (!presence) {
    return
  }
  const room = worldRoom()
  presence.join(room, visit?.invite ?? '')
  if (!visit && currentUser.value) {
    presence.sendLayout(layout.value)
  }
}

function applyHostLayout() {
  if (!pendingHostLayout || !scene.value || entering.value || reading.value) {
    return
  }
  visitLayout = pendingHostLayout
  pendingHostLayout = null
  scene.value.setObjects(worldObjects(), radius.value)
  showHint('Господар острова переставив будинки')
}

watch([entering, reading], applyHostLayout)

function onHostLayout(next: Layout) {
  if (!visit || Array.isArray(next) || layoutKey(next) === layoutKey(pendingHostLayout ?? visitLayout)) {
    return
  }
  pendingHostLayout = next
  applyHostLayout()
}

const round = (value: number) => Math.round(value * 100) / 100

function pushPresence() {
  const current = scene.value?.presence
  if (!current || !presence) {
    return
  }
  const state: PeerState = [round(current.x), round(current.z), round(current.heading), round(current.speed), current.inside]
  const now = performance.now()
  const previous = sentState
  const changed =
    !previous ||
    Math.abs(state[0] - previous[0]) > 0.02 ||
    Math.abs(state[1] - previous[1]) > 0.02 ||
    Math.abs(state[2] - previous[2]) > 0.02 ||
    state[3] !== previous[3] ||
    state[4] !== previous[4]
  if (changed || now - sentAt > PRESENCE_HEARTBEAT) {
    presence.sendState(state)
    sentState = state
    sentAt = now
  }
}

function startPresence() {
  if (!realtime || presence || !scene.value) {
    return
  }
  const remotes = scene.value.remotes
  const toState = (s: PeerState) => ({ x: s[0], z: s[1], heading: s[2], speed: s[3], inside: s[4] })
  presence = new Presence({
    onReset: (peers) => {
      remotes.clear()
      for (const peer of peers) {
        remotes.upsert(peer.id, peer.name, peer.avatar)
        if (peer.s) {
          remotes.setState(peer.id, toState(peer.s))
        }
      }
      peerCount.value = remotes.size
    },
    onJoin: (peer) => {
      remotes.upsert(peer.id, peer.name, peer.avatar)
      peerCount.value = remotes.size
    },
    onLeave: (id) => {
      remotes.remove(id)
      peerCount.value = remotes.size
    },
    onState: (id, s) => remotes.setState(id, toState(s)),
    onAvatar: (id, patch) => remotes.setAvatar(id, patch),
    onLayout: onHostLayout,
  })
  presence.setAvatar(avatarDiff(avatar.value))
  presence.join(worldRoom(), visit?.invite ?? '')
  presenceTimer = window.setInterval(pushPresence, PRESENCE_INTERVAL)
}

watch(avatar, (next) => presence?.setAvatar(avatarDiff(next)))

const inviteBusy = ref(false)

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    window.prompt('Скопіюйте посилання на свій острів:', text)
    return false
  }
}

async function shareIsland(renew: boolean) {
  if (inviteBusy.value) {
    return
  }
  inviteBusy.value = true
  try {
    const url = renew ? await renewInviteLink() : await inviteLink()
    if (await copyText(url)) {
      showHint(renew ? 'Нове посилання скопійовано, старе більше не діє' : 'Посилання на ваш острів скопійовано', 5000)
    }
  } catch {
    showHint('Не вдалося створити посилання')
  } finally {
    inviteBusy.value = false
  }
}

onMounted(async () => {
  // AI-NAVIGATOR-OFF onPhrase((text) => {
    // AI-NAVIGATOR-OFF if (isEcho(text) && !commands.match(text, navigatorContext.value) && !namesBuilding(text)) {
      // AI-NAVIGATOR-OFF return Promise.resolve(null)
    // AI-NAVIGATOR-OFF }
    // AI-NAVIGATOR-OFF return chat.value?.ask(text, true) ?? Promise.resolve(null)
  // AI-NAVIGATOR-OFF })
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', reserveSide)
  window.addEventListener('pageshow', onPageShow)
  window.addEventListener('popstate', onPopState)
  try {
    const world = await fetchWorld()
    objects.value = world.objects
    radius.value = world.island.radius
    siteName.value = world.site.name
    homeUrl.value = world.site.home
    // AI-NAVIGATOR-OFF aiProvider.value = world.ai
    if (webgl && stage.value) {
      scene.value = new WorldScene(stage.value, {
        reducedMotion,
        onObjectClick,
        onZoneChange,
        onLink,
        onMotion: (moving) => (sceneMoving.value = moving),
        onStandZone: (active) => (atStand.value = active),
        onStandLayout: (next) => (standLayout.value = next),
        onIslandSelect: (slug) => (islandSelected.value = slug),
        onIslandProblem: (problem) => (islandProblem.value = problem ? PROBLEMS[problem] : ''),
        onIslandChange,
        onBlocked: () => {
          showHint('Далі не пройти')
          // AI-NAVIGATOR-OFF announce('Далі не пройти.')
        },
        avatar: worldAvatar(),
        spawnJitter: realtime,
        quality: quality.value,
        onTier: (tier) => (qualityTier.value = tier),
        controls: controls.value,
        onCapture: (captured) => {
          if (captured) {
            showHint('Esc — звільнити курсор', 2600)
          }
        },
      })
      qualityTier.value = scene.value.tier
      buildWorld()
      startPresence()
      let lastDoor: string | null = null
      storage((store) => {
        lastDoor = store.getItem(LAST_DOOR_KEY)
        store.removeItem(LAST_DOOR_KEY)
      })
      const focus = new URLSearchParams(window.location.search).get('focus')
      restoreAtDoor(focus && bySlug(focus) ? focus : lastDoor)
      const initial = readParam()
      if (initial) {
        void openReading(initial, false)
      }
      void scene.value.reveal()
      showHint(
        touch
          ? 'Тапніть по землі, щоб іти. Біля дверей натисніть «Увійти».'
          : CONTROL_HINTS[controls.value],
        7000,
      )
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  // AI-NAVIGATOR-OFF onPhrase(null)
  // AI-NAVIGATOR-OFF disposeVoice()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', reserveSide)
  window.removeEventListener('pageshow', onPageShow)
  window.removeEventListener('popstate', onPopState)
  window.clearTimeout(hintTimer)
  window.clearInterval(presenceTimer)
  presence?.dispose()
  scene.value?.dispose()
})
</script>

<template>
  <div class="dw-app" :class="{ 'is-static': !webgl, 'is-entering': entering || reading || bookOpen, 'is-book': bookOpen && !entering && !reading }" :style="{ '--dw-reserved-right': `${reservedRight}px` }">
    <div v-if="webgl" ref="stage" class="dw-stage" aria-hidden="true" />

    <div v-if="visit" class="dw-visit" role="status">
      <template v-if="visit.kind === 'invite'">
        <span class="dw-visit__label">У гостях</span>
        <span>Острів <strong>{{ visit.name }}</strong></span>
        <span v-if="peerCount" class="dw-visit__peers">· тут ще {{ peerCount }}</span>
        <a class="dw-visit__exit" :href="visit.returnUrl">Повернутися</a>
      </template>
      <template v-else>
        <span class="dw-visit__label">Гостьовий перегляд</span>
        <span>Острів користувача <strong>{{ visit.name }}</strong></span>
        <span v-if="peerCount" class="dw-visit__peers">· тут ще {{ peerCount }}</span>
        <a class="dw-visit__exit" :href="visit.returnUrl">Вийти з перегляду</a>
      </template>
    </div>

    <header class="dw-topbar">
      <a class="dw-back" :href="homeUrl">
        <span aria-hidden="true">←</span>
        <span>Звичайний сайт</span>
      </a>
      <div class="dw-brand">
        <span class="dw-brand__eyebrow">Digital World</span>
        <span class="dw-brand__name">{{ siteName }}</span>
      </div>
      <span v-if="peerCount && !visit" class="dw-online" role="status">
        <span class="dw-online__dot" aria-hidden="true" />
        На острові ще {{ peerCount }}
      </span>
      <label v-if="webgl && !touch" class="dw-quality">
        <span class="dw-quality__label">Керування</span>
        <select v-model="controls" class="dw-quality__select" @change="onControlsChange">
          <option v-for="key in (Object.keys(CONTROL_LABELS) as ControlMode[])" :key="key" :value="key">{{ CONTROL_LABELS[key] }}</option>
        </select>
      </label>
      <label v-if="webgl" class="dw-quality">
        <span class="dw-quality__label">Графіка</span>
        <select v-model="quality" class="dw-quality__select" @change="onQualityChange">
          <option v-for="key in (Object.keys(QUALITY_LABELS) as Quality[])" :key="key" :value="key">{{ qualityLabel(key) }}</option>
        </select>
      </label>
    </header>

    <ObjectList
      v-if="objects.length"
      :objects="objects"
      :active="zone ?? (atStand ? STAND_SLUG : null)"
      :visiting="visit?.kind ?? null"
      :static-mode="!webgl"
      @select="(slug) => walkTo(slug)"
      @overview="scene?.overview()"
    />

    <div v-if="webgl && objects.length" ref="side" class="dw-side">
      <div class="dw-hud">
        <p v-if="hint" class="dw-hint" role="status">{{ hint }}</p>
      </div>
      <DoorCard v-if="zoneObject" :object="zoneObject" :touch="touch" @enter="enter(zoneObject.slug)" />
      <StandCard v-else-if="showStandCard" :touch="touch" :visiting="visit?.kind ?? null" @open="openBook" />
      <!-- AI-NAVIGATOR-OFF <NavigatorChat ref="chat" :provider="aiProvider" :context="contextForNavigator" :local="runLocal" :execute="runCommand" :urgent="runUrgent" :blocked="transitionRunning" /> -->
    </div>

    <GuestBook v-if="standLayout" :layout="standLayout" :passthrough="memberPage" :print-left="memberPage" @close="closeBook">
      <template v-if="standLayout.left" #left>
        <Transition name="dw-bookpage-fade">
          <IslandGuide
            v-if="islandShown"
            :objects="objects"
            :selected="islandSelected"
            @select="(slug) => scene?.selectIsland(slug)"
          />
          <AvatarEditor v-else-if="avatarShown" :avatar="avatar" @change="onAvatarChange" />
          <IslandDirectory
            v-else-if="directoryShown"
            side="left"
            :directory="directory"
            :failed="directoryFailed"
            :toggling="directoryToggling"
            @open="toggleIslandOpen"
          />
          <GuestBookPage v-else-if="!islandOpening && !islandClosing && !pageTurning" side="left" :autofocus="!touch" />
        </Transition>
      </template>
      <template #right>
        <Transition name="dw-bookpage-fade">
          <IslandDirectory
            v-if="directoryShown"
            :side="standLayout.left ? 'right' : 'single'"
            :directory="directory"
            :failed="directoryFailed"
            :toggling="directoryToggling"
            @open="toggleIslandOpen"
            @visit="visitIsland"
            @retry="loadDirectory"
          />
          <GuestBookPage
            v-else-if="!bookPageShown && !islandOpening && !islandClosing && !pageTurning"
            :side="standLayout.left ? 'right' : 'single'"
            :autofocus="!touch && !standLayout.left"
          />
        </Transition>
      </template>
    </GuestBook>
    <IslandToolbar
      v-if="(bookPageShown || pageTurning) && standLayout"
      :page="bookPage"
      :busy="pageTurning"
      :mode="islandMode"
      :selected="islandSelected"
      :status="pageStatus"
      :problem="bookPage === 'island' ? islandProblem : ''"
      :touch="touch"
      :sharing="inviteBusy"
      @page="switchPage"
      @mode="setIslandMode"
      @rotate="rotateIsland"
      @reset="resetPage"
      @sign-out="signOutFromIsland"
      @invite="shareIsland"
    >
      <AvatarEditor v-if="avatarShown && !standLayout.left" compact :avatar="avatar" @change="onAvatarChange" />
    </IslandToolbar>

    <!-- AI-NAVIGATOR-OFF <VoiceDock v-if="canListen && webgl && objects.length && (entering || reading)" /> -->

    <ReadingHud
      v-if="reading"
      :title="reading.title"
      :touch="touch"
      @exit="exitReading()"
      @read="scene?.readHere()"
      @page="openRegularPage"
    />

    <div v-if="loading" class="dw-status" role="status">
      <span class="dw-spinner" aria-hidden="true" />
      Завантажуємо світ…
    </div>
    <div v-else-if="error" class="dw-status is-error" role="alert">
      Не вдалося завантажити світ: {{ error }}.
      <a :href="homeUrl">Перейти на сайт</a>
    </div>
    <p v-else-if="!webgl" class="dw-status is-note">
      Ваш браузер не підтримує WebGL, тому показуємо розділи списком.
    </p>
  </div>
</template>

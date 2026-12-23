<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  toRaw,
  onMounted,
  provide,
  ref,
  shallowRef,
  useId,
  watch,
  watchEffect,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BaseDialog from '../components/BaseDialog.vue'
import UserAvatar from '../components/UserAvatar.vue'
import RowMenu from '../components/RowMenu.vue'
import AccessLocked from '../components/AccessLocked.vue'
import LoadingSkeleton from '../components/LoadingSkeleton.vue'
import WbDivisionPicker from '../components/whiteboard/WbDivisionPicker.vue'
import { accessVersion, lockedDivision } from '../utils/akses'
import WbRichText from '../components/whiteboard/WbRichText'
import { usePhone } from '../composables/usePhone'
import WbCard from '../components/whiteboard/WbCard.vue'
import WbTrashPanel from '../components/whiteboard/WbTrashPanel.vue'
import WbConnector from '../components/whiteboard/WbConnector.vue'
import WbMinimap from '../components/whiteboard/WbMinimap.vue'
import WbIsland from '../components/whiteboard/WbIsland.vue'
import WbCursors, { type RemoteCursor } from '../components/whiteboard/WbCursors.vue'
import WbConnectorDialog from '../components/whiteboard/WbConnectorDialog.vue'
import WbCommentsPanel from '../components/whiteboard/WbCommentsPanel.vue'
import WbMoveDialog from '../components/whiteboard/WbMoveDialog.vue'
import WbLinkDialog from '../components/whiteboard/WbLinkDialog.vue'
import WbInk from '../components/whiteboard/WbInk.vue'
import WbPenBar from '../components/whiteboard/WbPenBar.vue'
import WbTemplateDialog from '../components/whiteboard/WbTemplateDialog.vue'
import WbExportDialog from '../components/whiteboard/WbExportDialog.vue'
import WbListView from '../components/whiteboard/WbListView.vue'
import WbShapePalette from '../components/whiteboard/WbShapePalette.vue'
import WbShapeStyle from '../components/whiteboard/WbShapeStyle.vue'
import WbDiagramHandles from '../components/whiteboard/WbDiagramHandles.vue'
import WbContextMenu, { type MenuItem } from '../components/whiteboard/WbContextMenu.vue'
import WbStylePanel from '../components/whiteboard/WbStylePanel.vue'
import WbImageDialog from '../components/whiteboard/WbImageDialog.vue'
import WbTeamDialog from '../components/whiteboard/WbTeamDialog.vue'
import WbPicker from '../components/whiteboard/WbPicker.vue'
import WbLinkTargetDialog from '../components/whiteboard/WbLinkTargetDialog.vue'
import type { DrawnLine } from '../components/whiteboard/WbConnector.vue'
import type { ConnectorUpdate } from '../components/whiteboard/WbConnectorDialog.vue'
import {
  angleFrom,
  center as boxCenter,
  isContainer,
  laneOrient,
  newShapeContent,
  rotatedBounds,
  LINE_PRESETS,
  MESSAGE_DEFAULT_Y,
  isLifeline,
  isMindmap,
  laneBandOf,
  portInset,
  portPoint,
  portsFor,
  erdHeight,
  actionEdited,
  frameBox,
  frameImage,
  isFrame,
  resizeBox,
  rotatePoint,
  routeConnector,
  rowAt,
  rowPortPoint,
  simplifyBends,
  snap45,
  type Handle,
  type Port,
  type Pt,
  type ShapeContent,
  type PaletteEntry,
  type Attach,
  type ShapeLink,
  clampTail,
} from '../utils/wbShapes'
import {
  addLane,
  containerMembers,
  containersAt,
  laneBoxes,
  laneIndexAt,
  removeLane,
  swapLanes,
} from '../utils/wbContainers'
import { BOUNDARY_HOSTS, BOUNDARY_SHAPE, attachAt, attachedBox } from '../utils/wbBoundary'
import {
  GAP_X,
  descendants,
  hiddenByFold,
  layoutMind,
  mindTree,
  newChildSide,
  sideOf,
  type MindNode,
} from '../utils/wbMindmap'
import { DIR_PORTS, placeNext, type Dir } from '../utils/wbQuickAdd'
import { dragGuides, type DragGuides } from '../utils/wbGuides'
import { inkColor, penColors } from '../components/whiteboard/wbColors'
import { caretHint, type CaretHint } from '../components/whiteboard/caret'
import { ApiError, notifyUnauthorized } from '../api/client'
import {
  boardActivity,
  checklistOp,
  createCard,
  createConnector,
  createDrawing,
  deleteCards,
  deleteConnector,
  downloadUrl,
  drawingOp,
  fetchPreview,
  fromTemplate,
  getBoard,
  moveCards,
  patchCards,
  renameBoard,
  replaceFile,
  restoreBatch,
  searchBoards,
  setTemplate,
  tableOp,
  updateConnector,
  uploadFile,
  type BoardView,
  type CardHit,
  type CardPatch,
  type ChecklistOp,
  type NewCard,
  type PenStroke,
  type SearchResult,
  type TableOp,
  type TemplateInfo,
  listBoards,
  listHomes,
} from '../api/whiteboard'
import { takeBoard } from '../api/wbEarly'
import { formatBytes } from '../utils/attachment'
import { pastedFiles } from '../utils/pasteFiles'
import { useSessionStore } from '../stores/session'
import { formatDateTime } from '../utils/format'
import {
  activityDays,
  activityText,
  findCards,
  bounds,
  cardLabel,
  cardTitle,
  LOD_ZOOM,
  clamp,
  colors,
  columnLayout,
  columnOrderAt,
  COORD_LIMIT,
  DRAWING_SPACE,
  defaultSize,
  drawingPoints,
  emptyContent,
  fitView,
  GRID,
  hitStroke,
  intersects,
  kindLabel,
  MAX_DRAWING_POINTS,
  MAX_SIZE,
  MAX_STROKE_POINTS,
  MAX_STROKES,
  MAX_ZOOM,
  MIN_SIZE,
  MIN_ZOOM,
  nearestInDirection,
  newId,
  plainText,
  readingOrder,
  simplify,
  snap,
  strokesBox,
  toWorld,
  visibleWorld,
  wheelPixels,
  wheelZoomFactor,
  zoomAt,
  DRAG_OFFSET,
  type Activity,
  type CaptionContent,
  type Card,
  type NoteContent,
  type CardColor,
  type CardStyle,
  type Crop,
  type CardKind,
  type ChecklistContent,
  type Connector,
  type Direction,
  type DrawingContent,
  type Rect,
  type HeadingContent,
  type PMNode,
  type Viewport,
} from '../utils/whiteboard'
import {
  LINE_FIELDS,
  geo,
  layoutPatches,
  lineBlocked,
  linePatch,
  lineSnap,
  chainContentVersion,
  push,
  type Geo,
  type Step,
} from '../utils/wbHistory'
import { WbSocket, reconnectDelay, type SocketState } from '../utils/wbSocket'
import {
  arrange,
  expand,
  group as groupPaths,
  hasGroup,
  remap,
  tidy,
  ungroup as ungroupPaths,
  unitOf,
  units,
  type AlignKind,
} from '../utils/wbGroups'
import { normalize, pasteStyle, styleKeys, type StyleKey } from '../utils/wbStyle'
import {
  DEFAULT_PERSON,
  PERSON_LAYOUTS,
  PERSON_SIZES,
  PERSON_VIEWS,
  gridAt,
  personSize,
  type PersonContent,
  type PersonInfo,
} from '../utils/wbPerson'
import { HELP, find as findShortcut, label as keyLabel, type ShortcutId } from '../utils/wbShortcuts'
import { restack, stackOrder, stackRanks, type StackKind } from '../utils/wbStack'

// Whiteboard seperti Milanote (docs/whiteboard.md): semua adalah papan. /whiteboard membuka papan akar bersama,
// /whiteboard/:id membuka papan lain di kanvas yang sama. Data dari server adalah sumber kebenaran: perubahan
// dikirim per field lewat REST, isi kartu dijaga content_version. Sejak W2 perubahan orang lain, kehadiran, kursor,
// pilihan, gerakan seret, dan kunci edit datang lewat WebSocket (utils/wbSocket.ts).
const route = useRoute()
const router = useRouter()
const uid = useId()
const session = useSessionStore()
const myId = computed(() => session.user?.id ?? 0)
const boardKey = computed(() =>
  typeof route.params.id === 'string' && route.params.id ? route.params.id : 'root',
)

const board = shallowRef<BoardView | null>(null)
const cards = shallowRef<Card[]>([])
const canWrite = ref(false)
const state = ref<'loading' | 'error' | 'ok'>('loading')
const loadError = ref('')
// Revisi 68: papan divisi lain tanpa izin, dari REST atau dari hub saat izin berakhir.
const locked = ref<{ id: number; name: string } | null>(null)
const divisionPicker = ref(false)
let abort: AbortController | null = null

// Id papan yang sedang terbuka untuk API tulis; "root" sampai jawaban pertama datang.
const bid = computed(() => board.value?.id ?? boardKey.value)
const byId = computed(() => new Map(cards.value.map((c) => [c.id, c])))
const connectors = shallowRef<Connector[]>([])

// Geometri tampil (W3): isi kolom ditumpuk di kolomnya dan kolom memanjang mengikuti isinya. Posisi tersimpan isi
// kolom diabaikan selama kartunya ada di kolom.
const layout = computed(() => columnLayout(cards.value))
function shown(c: Card): Card {
  const ch = layout.value.children.get(c.id)
  if (ch) return { ...c, x: ch.x, y: ch.y, w: ch.w, z: ch.z + 1 }
  const h = layout.value.heights.get(c.id)
  return h === undefined ? c : { ...c, h }
}
const shownCards = computed(() => cards.value.map(shown))
const shownById = computed(() => new Map(shownCards.value.map((c) => [c.id, c])))

function upsertConnectors(list: Connector[]) {
  const map = new Map(connectors.value.map((c) => [c.id, c]))
  for (const c of list) {
    const cur = map.get(c.id)
    if (cur && cur.version > c.version) continue
    map.set(c.id, c)
    lastSeq = Math.max(lastSeq, c.seq)
  }
  connectors.value = [...map.values()]
}
function removeConnectors(ids: string[]) {
  const gone = new Set(ids)
  connectors.value = connectors.value.filter((c) => !gone.has(c.id))
}
// seq terbesar yang sudah diterapkan; dikirim saat join supaya server menyusulkan perubahan yang terlewat.
let lastSeq = 0

function upsert(updated: Card[]) {
  const map = new Map(cards.value.map((c) => [c.id, c]))
  for (const c of updated) {
    const cur = map.get(c.id)
    // Versi yang tidak lebih baru dari yang dipegang diabaikan, jadi urutan sampai yang acak tidak mengembalikan
    // keadaan lama.
    if (cur && cur.version > c.version) continue
    // Isi lokal yang simpanannya masih berjalan tidak ditimpa jawaban yang isinya belum memuatnya (mis. jawaban ubah
    // tinggi tabel atau tambah lane yang dikirim bersamaan), supaya baris baru tidak hilang sesaat dan fokus editor
    // tidak lepas. Jawaban simpan isi itu sendiri membawa content_version yang lebih tinggi; tetapi selama simpan
    // yang lebih baru masih antre (hitungan lebih dari satu, karena upsert jalan sebelum hitungannya turun), jawaban
    // simpan yang lebih lama juga tidak boleh menimpa (gerbang revisi 60: isi tahap lalu Enter cepat di editor daftar
    // sempat menghapus baris baru sesaat, fokus jatuh ke body, dan ketikan berikutnya hilang).
    const pend = pendingContent.get(c.id) ?? 0
    const keep = cur && pend > 0 && (c.content_version <= cur.content_version || pend > 1)
    map.set(c.id, keep ? { ...c, content: cur.content } : c)
    lastSeq = Math.max(lastSeq, c.seq)
  }
  cards.value = [...map.values()]
}
// Jumlah simpan isi yang masih berjalan per kartu (queueContent).
const pendingContent = new Map<string, number>()
function patchLocal(id: string, fields: Partial<Card>) {
  cards.value = cards.value.map((c) => (c.id === id ? { ...c, ...fields } : c))
}
function removeLocal(ids: string[]) {
  const gone = new Set(ids)
  cards.value = cards.value.filter((c) => !gone.has(c.id))
  if ([...selected.value].some((id) => gone.has(id)))
    select([...selected.value].filter((id) => !gone.has(id)))
  if (focusedId.value && gone.has(focusedId.value)) focusedId.value = null
}

async function load(keepView = false) {
  abort?.abort()
  const ctrl = new AbortController()
  abort = ctrl
  if (!keepView) state.value = 'loading'
  try {
    // Revisi 68: yang tidak membuka Hub langsung diarahkan ke papan divisinya tanpa meminta Hub (403 di console).
    // Jawaban 403 dengan home di bawah tetap menangani tautan lama berisi id Hub.
    if (boardKey.value === 'root' && session.user && !session.user.can_see_hub) {
      const own = (await listHomes()).homes.find((h) => h.division_id === session.user?.division_id)
      if (ctrl.signal.aborted) return
      if (own?.board_id) {
        void router.replace({ name: 'whiteboard-board', params: { id: own.board_id } })
        return
      }
    }
    const res = await ((!keepView && takeBoard(boardKey.value)) || getBoard(boardKey.value, ctrl.signal))
    // Jawaban dari takeBoard tidak bisa dibatalkan signal; navigasi ke papan lain di tengahnya diabaikan di sini.
    if (ctrl.signal.aborted) return
    board.value = res.board
    canWrite.value = res.can_write
    if (!keepView) startMount()
    cards.value = res.board.cards
    connectors.value = res.board.connectors ?? []
    lastSeq = res.board.seq
    locked.value = null
    state.value = 'ok'
    sendJoin()
    if (!keepView) {
      await nextTick()
      measure()
      fit()
    }
    void jumpToQueryCard()
  } catch (e) {
    if (ctrl.signal.aborted) return
    // Hub untuk yang tidak membukanya: ganti URL ke papan divisinya tanpa menambah riwayat.
    const home = e instanceof ApiError ? e.noAccess?.home : undefined
    if (home) {
      void router.replace({ name: 'whiteboard-board', params: { id: home } })
      return
    }
    locked.value = lockedDivision(e)
    loadError.value =
      e instanceof ApiError ? e.message : 'Papan gagal dimuat. Periksa koneksi, lalu coba lagi.'
    state.value = 'error'
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Bar atas: breadcrumb, judul, cari

// Izin yang baru disetujui membuka papan yang sedang terkunci tanpa muat ulang halaman.
watch(accessVersion, () => {
  if (locked.value) void load()
})

const crumbs = computed(() => board.value?.crumbs ?? [])
// Revisi 63 O4: papan divisi yang tidak boleh diubah pelaku (can_write dari server) diberi tanda di kepala papan.
const readOnlyNote = computed(() =>
  board.value?.division_name && !canWrite.value
    ? `Kamu melihat papan divisi ${board.value.division_name}. Hanya anggota divisi ini yang bisa mengubahnya.`
    : '',
)
const parentCrumb = computed(() => crumbs.value.at(-2) ?? null)
// Pemilih "Papan divisi lain": hanya untuk yang tidak membuka Hub dan bisa meminta izin. Untuk Direksi dan Sekretaris
// server hanya mengirim papan divisi direksi lain (revisi 78), karena Whiteboard divisi biasa tidak bisa diminta.
const otherBoards = computed(() => !session.user?.can_see_hub && !!session.user?.can_ask_access)
// Revisi 68: breadcrumb yang tidak membuka Hub (selain Admin, revisi 73) berawal dari papan divisi.
function crumbLink(i: number) {
  return i === 0 && session.user?.can_see_hub
    ? { name: 'whiteboard' }
    : { name: 'whiteboard-board', params: { id: crumbs.value[i]!.id } }
}

const titleEditing = ref(false)
const titleDraft = ref('')
const titleError = ref('')
const titleInput = ref<HTMLInputElement | null>(null)
const titleButton = ref<HTMLButtonElement | null>(null)

async function editTitle() {
  if (!board.value?.can_rename) return
  titleDraft.value = board.value.title
  titleError.value = ''
  titleEditing.value = true
  await nextTick()
  titleInput.value?.select()
}

function applyTitle(title: string, version: number) {
  const b = board.value
  if (!b) return
  board.value = {
    ...b,
    title,
    version,
    crumbs: b.crumbs.map((c) => (c.id === b.id ? { ...c, title } : c)),
  }
}

async function saveTitle() {
  const b = board.value
  if (!b) return
  const t = titleDraft.value.trim()
  if (!t || t === b.title) {
    titleEditing.value = false
    return
  }
  try {
    const res = await saving(() => renameBoard(b.id, t, b.version))
    if (!res) return
    applyTitle(res.board.title, res.board.version)
    titleEditing.value = false
    await nextTick()
    titleButton.value?.focus()
  } catch (e) {
    titleError.value = e instanceof ApiError ? e.message : 'Judul gagal disimpan.'
  }
}

function onTitleKey(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    saveTitle()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    titleEditing.value = false
    nextTick(() => titleButton.value?.focus())
  }
}

const searchOpen = ref(false)
const query = ref('')
const results = shallowRef<SearchResult[] | null>(null)
// Kartu yang isinya cocok (W4), di semua papan.
const cardHits = shallowRef<CardHit[]>([])
const searchError = ref('')
const searchBox = ref<HTMLElement | null>(null)

async function search() {
  const q = query.value.trim()
  searchError.value = ''
  results.value = null
  if ([...q].length < 2) {
    searchError.value = 'Ketik minimal 2 huruf untuk mencari.'
    return
  }
  try {
    const res = await searchBoards(q)
    cardHits.value = res.cards ?? []
    results.value = res.results
  } catch (e) {
    searchError.value = e instanceof ApiError ? e.message : 'Pencarian gagal. Coba lagi.'
  }
}

// Kepala papan di ponsel (revisi 65 M4): satu baris, Cari, Riwayat, dan Daftar masuk menu "...". Kolom cari terbuka
// dari menu dan tertutup lagi dengan Escape atau ketukan di luar, supaya kanvas tidak tertutup.
const phone = usePhone()
const presenceMax = computed(() => (phone.value ? 2 : 5))

function closeSearch() {
  results.value = null
  cardHits.value = []
  searchError.value = ''
  searchOpen.value = false
}

function openSearch() {
  searchOpen.value = true
  nextTick(() => document.getElementById(`${uid}-q`)?.focus())
}

function onSearchKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && (results.value || searchError.value || searchOpen.value)) {
    e.preventDefault()
    closeSearch()
  }
}

function onDocPointer(e: PointerEvent) {
  if (searchBox.value && !searchBox.value.contains(e.target as Node)) closeSearch()
}
onMounted(() => document.addEventListener('pointerdown', onDocPointer))

// ---------------------------------------------------------------------------------------------------------------
// Viewport

const canvas = ref<HTMLElement | null>(null)
const view = ref<Viewport>({ x: 48, y: 48, zoom: 1 })
// Revisi 80 O3: template dan computed yang dirender hanya membaca zoom. Geser (x, y) tidak boleh me-render ulang
// halaman; transform dunia dan posisi grid ditulis langsung ke elemen di bawah. computed tidak memicu ulang bila
// nilainya sama, jadi geser tanpa zoom tidak menyentuh pembacanya.
const zoom = computed(() => view.value.zoom)
const viewOf = () => view.value
const size = ref({ w: 0, h: 0 })
let ro: ResizeObserver | null = null

function measure() {
  const el = canvas.value
  if (el) size.value = { w: el.clientWidth, h: el.clientHeight }
}
onMounted(() => {
  ro = new ResizeObserver(measure)
  if (canvas.value) ro.observe(canvas.value)
})
watch(canvas, (el, old) => {
  if (old) ro?.unobserve(old)
  if (el) {
    ro?.observe(el)
    measure()
  }
})

// Di bawah 768 px bar pilihan (dua baris) menempati sekitar 110 px teratas kanvas, dan kontrol zoom serta tombol
// Tambah sekitar 110 px terbawah.
const FIT_TOP_PHONE = 160
const FIT_BOTTOM_PHONE = 120
function fit() {
  const w = size.value.w
  const phone = w < 768
  view.value = fitView(
    shownCards.value,
    w,
    size.value.h,
    phone ? FIT_TOP_PHONE : 48,
    phone ? FIT_BOTTOM_PHONE : 48,
  )
}
function zoomBy(factor: number) {
  view.value = zoomAt(view.value, size.value.w / 2, size.value.h / 2, view.value.zoom * factor)
}
const zoomPercent = computed(() => Math.round(zoom.value * 100))

const world = ref<HTMLElement | null>(null)
const gridEl = ref<HTMLElement | null>(null)
const gridOn = ref(true)
// Snap terpisah dari grid sejak revisi 50 (menu klik kanan punya keduanya).
const snapOn = ref(true)
// Revisi 76 D9: titik tiap 48 px dan disembunyikan di bawah zoom 50%, supaya papan yang diperkecil tidak berbintik.
// Snap tetap 8 px (GRID).
const gridShown = computed(() => gridOn.value && zoom.value >= 0.5)
// Selama tampilan bergerak dunia jadi layer komposit sendiri, jadi geser dan zoom dikerjakan compositor tanpa paint
// ulang 500 kartu (trace O3: Layerize 1,4 detik dalam 6 detik gestur). Dilepas 200 ms setelah diam supaya teks
// di-raster ulang tajam di zoom baru; will-change permanen membuat teks buram setelah zoom.
let stillTimer = 0
onBeforeUnmount(() => window.clearTimeout(stillTimer))
watchEffect(
  () => {
    const v = view.value
    const w = world.value
    if (w) {
      w.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`
      w.style.willChange = 'transform'
      window.clearTimeout(stillTimer)
      stillTimer = window.setTimeout(() => (w.style.willChange = ''), 200)
    }
    const g = gridEl.value
    if (!g) return
    const step = GRID * 6 * v.zoom
    const mod = (n: number) => ((n % step) + step) % step
    g.style.inset = `${-step}px 0 0 ${-step}px`
    g.style.backgroundSize = `${step}px ${step}px`
    g.style.transform = `translate(${mod(v.x)}px, ${mod(v.y)}px)`
  },
  { flush: 'post' },
)

function centerWorld() {
  return toWorld(view.value, size.value.w / 2, size.value.h / 2)
}

function centerOn(x: number, y: number) {
  const z = view.value.zoom
  view.value = { zoom: z, x: size.value.w / 2 - x * z, y: size.value.h / 2 - y * z }
}

function reveal(stored: Card) {
  const card = shownById.value.get(stored.id) ?? stored
  const tl = toWorld(view.value, 0, 0)
  const br = toWorld(view.value, size.value.w, size.value.h)
  if (card.x >= tl.x && card.y >= tl.y && card.x + card.w <= br.x && card.y + card.h <= br.y) return
  centerOn(card.x + card.w / 2, card.y + card.h / 2)
}

// ---------------------------------------------------------------------------------------------------------------
// Pilihan, fokus, dan kartu yang dirender

const selected = ref<Set<string>>(new Set())
const focusedId = ref<string | null>(null)
// Revisi 80 O3: handler tetap, bukan `focusedId = c.id` inline. focus bukan emit kartu, jadi fungsi inline yang baru
// di setiap render dianggap attr berubah dan memaksa 500 kartu render ulang di setiap gerakan seret atau geser.
function onCardFocus(e: FocusEvent) {
  const id = (e.currentTarget as HTMLElement).dataset.card
  if (id) focusedId.value = id
}
const editingId = ref<string | null>(null)

function select(ids: string[]) {
  selected.value = new Set(ids)
}

// Gerakan seret orang lain yang sedang berlangsung, menimpa posisi tersimpan sampai dilepas atau 3 detik diam.
const remoteMoves = shallowRef<Map<string, { x: number; y: number; w: number; h: number; at: number }>>(
  new Map(),
)

// Culling: hanya kartu di area terlihat plus satu layar margin yang di-mount. Kartu terpilih, terfokus, dan yang
// sedang diedit selalu ikut, supaya fokus keyboard dan editor tidak hilang saat kanvas digeser.
// Area culling dibulatkan ke seperempat layar, supaya geser kecil tidak menghitung ulang daftar kartu. Margin satu
// layar di visibleWorld jauh lebih besar dari galat pembulatan itu.
const cullKey = computed(() => {
  const qw = (size.value.w || 1) / 4
  const qh = (size.value.h || 1) / 4
  return `${Math.round(view.value.x / qw)},${Math.round(view.value.y / qh)},${view.value.zoom}`
})
const rendered = computed(() => {
  const [qx, qy, z] = cullKey.value.split(',').map(Number) as [number, number, number]
  const w = size.value.w || 1
  const h = size.value.h || 1
  const area = visibleWorld({ x: (qx * w) / 4, y: (qy * h) / 4, zoom: z }, w, h)
  const keep = new Set([...selected.value, focusedId.value, editingId.value])
  const moves = remoteMoves.value
  const list = shownCards.value.map((c) => {
    const m = moves.get(c.id)
    return m ? { ...c, x: m.x, y: m.y, w: m.w, h: m.h } : c
  })
  const hidden = mind.value.hidden
  const shown = list.filter((c) => !hidden.has(c.id) && (keep.has(c.id) || intersects(area, c)))
  // Kartu yang sedang diedit diurutkan dengan letak awal sesi editnya: kelas yang diputar bergeser saat tingginya
  // ikut isi (revisi 57d3), dan node DOM yang berpindah urutan kehilangan fokus editornya.
  const ed = editingId.value
  const at = ed ? editBefore.get(ed) : undefined
  const cap = mountCap.value
  const capped = (cs: Card[]) => (cap === Infinity ? cs : cs.filter((c, i) => i < cap || keep.has(c.id)))
  if (!at) return capped(readingOrder(shown))
  const real = new Map(shown.map((c) => [c.id, c]))
  return capped(
    readingOrder(shown.map((c) => (c.id === ed ? { ...c, x: at.x, y: at.y } : c))).map((c) =>
      real.get(c.id)!,
    ),
  )
})

// Revisi 80 O3: setelah papan dimuat kartu di-mount bertahap saat browser diam, urut baca dari atas, supaya 500 kartu
// tidak memblokir main thread sekaligus (ponsel: long task 0,9 detik). Langkah membesar selama di bawah anggaran,
// karena sebagian biayanya tetap per langkah (pola yang sama dengan papan Task).
const MOUNT_FIRST = 40
const MOUNT_BUDGET_MS = 40
const mountCap = ref(Infinity)
let mountHandle = 0
let mountStep = 20
const hasIdle = 'requestIdleCallback' in window
const onIdle = (cb: () => void) =>
  hasIdle ? requestIdleCallback(cb, { timeout: 200 }) : window.setTimeout(cb, 16)
const cancelIdle = (h: number) => (hasIdle ? cancelIdleCallback(h) : window.clearTimeout(h))
function mountMore() {
  mountHandle = onIdle(async () => {
    const t0 = performance.now()
    const next = mountCap.value + mountStep
    mountCap.value = next >= shownCards.value.length ? Infinity : next
    await nextTick()
    const dt = performance.now() - t0
    // Tidak turun di bawah 20: ponsel 4x mengukur ~30 ms per langkah baik 4 maupun 20 kartu (patch kartu yang sudah
    // ada), jadi langkah kecil hanya menambah jumlah langkah (mount penuh 9 detik).
    if (dt < MOUNT_BUDGET_MS * 0.6) mountStep = Math.ceil(mountStep * 1.5)
    else if (dt > MOUNT_BUDGET_MS) mountStep = Math.max(20, Math.floor(mountStep * 0.6))
    if (mountCap.value !== Infinity) mountMore()
  })
}
function startMount() {
  cancelIdle(mountHandle)
  mountStep = 20
  mountCap.value = MOUNT_FIRST
  mountMore()
}
onBeforeUnmount(() => cancelIdle(mountHandle))
const ordered = computed(() => readingOrder(shownCards.value.filter((c) => !mind.value.hidden.has(c.id))))

// Kartu ikut bergeser saat diseret bila kartu itu sendiri atau kolomnya terpilih, atau ia anggota wadah yang
// sedang diseret (revisi 54b).
const carried = ref<Set<string>>(new Set())
// Kartu yang sedang diseret diberi bayangan angkat (revisi 76).
const lifting = ref(false)
// Panduan sejajar dan jarak selama seret (revisi 76 D9), dalam koordinat dunia.
const guides = shallowRef<DragGuides | null>(null)
function dragged(c: Card) {
  return (
    selected.value.has(c.id) || carried.value.has(c.id) || (!!c.column_id && selected.value.has(c.column_id))
  )
}

// Anggota wadah di antara ids beserta grupnya (grup selalu bergerak utuh), di luar ids itu sendiri.
function containerCarry(ids: string[]): string[] {
  const boxes = (id: string) => shownById.value.get(id)
  const containers = ids.flatMap((id) => {
    const c = boxes(id)
    return c?.kind === 'shape' && isContainer(c.content as ShapeContent) ? [c] : []
  })
  const have = new Set(ids)
  const out = new Set<string>()
  if (containers.length) {
    const members = containerMembers(
      containers,
      shownCards.value,
      (c) => rotatedBounds(c, rotations.value.get(c.id) ?? 0),
      (id) => (rotations.value.get(id) ?? 0) !== 0,
    )
    for (const m of members) for (const u of unitIds(m)) if (!have.has(u)) out.add(u)
  }
  // Revisi 57d4: event batas ikut task-nya, juga task yang ikut terseret wadahnya.
  for (const e of boundaryEvents([...have, ...out])) for (const u of unitIds(e)) if (!have.has(u)) out.add(u)
  return [...out]
}
// Event batas (revisi 57d4) yang menempel di salah satu task ids.
function boundaryEvents(ids: Iterable<string>): string[] {
  const tasks = new Set(ids)
  return shownCards.value.flatMap((c) => {
    const a = c.kind === 'shape' ? (c.content as ShapeContent).attach : undefined
    return a && tasks.has(a.card) && !tasks.has(c.id) ? [c.id] : []
  })
}
// Letak baru event batas task id bila kotak task menjadi box (sesudah ubah ukuran).
function boundaryFollow(id: string, box: Rect): { id: string; after: Geo }[] {
  return boundaryEvents([id]).flatMap((eid) => {
    const e = byId.value.get(eid)
    const a = (e?.content as ShapeContent | undefined)?.attach
    if (!e || !a || e.locked) return []
    const p = attachedBox(box, a, e.w, e.h)
    return p.x === e.x && p.y === e.y ? [] : [{ id: eid, after: p }]
  })
}
const isBoundaryHost = (c: Card) =>
  c.kind === 'shape' &&
  BOUNDARY_HOSTS.has((c.content as ShapeContent).shape) &&
  ((c.content as ShapeContent).rotation || 0) === 0
// Event antara yang dilepas sendirian: menempel ke tepi task terdekat (letaknya ditarik tepat ke tepi dan dinaikkan di
// atas task), atau lepas dari task-nya bila dilepas jauh dari tepi. Mengembalikan isi baru event bila berubah.
function attachBoundary(changes: { id: string; after: Geo }[], moving: Set<string>): ShapeContent | null {
  if (changes.length !== 1) return null
  const ch = changes[0]!
  const ev = byId.value.get(ch.id)
  const sc = ev?.kind === 'shape' ? (ev.content as ShapeContent) : null
  if (!ev || !sc || sc.shape !== BOUNDARY_SHAPE || (sc.rotation || 0) !== 0) return null
  const cx = (ch.after.x ?? ev.x) + ev.w / 2
  const cy = (ch.after.y ?? ev.y) + ev.h / 2
  let host: Card | null = null
  let attach: Attach | null = null
  for (const t of [...shownCards.value].sort((a, b) => b.z - a.z)) {
    if (moving.has(t.id) || !isBoundaryHost(t)) continue
    const a = attachAt(t, { x: cx, y: cy })
    if (a) {
      host = t
      attach = { card: t.id, ...a }
      break
    }
  }
  if (!host || !attach) {
    if (!sc.attach) return null
    const next = { ...sc }
    delete next.attach
    return next
  }
  const p = attachedBox(host, attach, ev.w, ev.h)
  ch.after.x = p.x
  ch.after.y = p.y
  if (ev.z <= host.z) ch.after.z = Math.max(...cards.value.map((c) => c.z)) + 1
  const same = sc.attach && JSON.stringify(sc.attach) === JSON.stringify(attach)
  return same ? null : { ...sc, attach }
}
// Geometri tampil plus geser seret, untuk ujung garis penghubung.
const geomMap = computed(() => {
  const { dx, dy } = dragOffset.value
  const out = new Map<string, Rect>()
  for (const c of shownCards.value) {
    const d = dragged(c)
    const r = gestureResizeId.value === c.id ? resizeDelta.value : { dx: 0, dy: 0, dw: 0, dh: 0 }
    out.set(c.id, {
      x: c.x + (d ? dx : 0) + r.dx,
      y: c.y + (d ? dy : 0) + r.dy,
      w: c.w + r.dw,
      h: c.h + r.dh,
    })
  }
  return out
})
const rovingId = computed(() => focusedId.value ?? ordered.value[0]?.id ?? null)

const cardRefs = new Map<string, HTMLElement>()
function setCardRef(id: string, inst: unknown) {
  const el = (inst as { el?: HTMLElement } | null)?.el
  if (el) cardRefs.set(id, el)
  else cardRefs.delete(id)
}

async function focusCard(id: string) {
  focusedId.value = id
  const card = byId.value.get(id)
  if (card) reveal(card)
  await nextTick()
  cardRefs.get(id)?.focus()
}

// Lompat ke kartu dari hasil pencarian isi (W4): ?kartu=<id>. Hanya setelah papan tujuan selesai dimuat, dan
// parameternya dibuang sesudah dipakai supaya muat ulang halaman tidak melompat lagi.
async function jumpToQueryCard() {
  const id = typeof route.query.kartu === 'string' ? route.query.kartu : ''
  const b = board.value
  if (
    !id ||
    state.value !== 'ok' ||
    !b ||
    (b.id !== boardKey.value && !(boardKey.value === 'root' && b.is_root))
  )
    return
  // Revisi 81: dari notifikasi sebutan, komentarnya ikut dibuka.
  const comment = typeof route.query.komentar === 'string' ? route.query.komentar : ''
  void router.replace({ query: { ...route.query, kartu: undefined, komentar: undefined } })
  if (!byId.value.has(id)) {
    showToast('Kartu itu sudah tidak ada di papan ini.')
    return
  }
  listMode.value = false
  await nextTick()
  select([id])
  await focusCard(id)
  if (comment) {
    commentFocus.value = comment
    commentsFor.value = id
  }
}
watch(
  () => route.query.kartu,
  () => void jumpToQueryCard(),
)

// Tampilan Daftar (W4): kanvas tetap terpasang (tersembunyi), jadi kembali ke kanvas tidak memuat ulang papan.
const listMode = ref(false)
async function toCanvas(id: string) {
  listMode.value = false
  await nextTick()
  measure()
  select([id])
}
async function listShow(id: string) {
  await toCanvas(id)
  await focusCard(id)
}
async function listEdit(id: string) {
  await toCanvas(id)
  startEdit(id)
}
function listOpen(id: string) {
  const c = byId.value.get(id)
  if (c) openBoard(c)
}
function listMove(id: string) {
  select([id])
  moveError.value = ''
  moveOpen.value = true
}
function listRemove(id: string) {
  select([id])
  void removeSelected()
}

// Template (W4)
const templateOpen = ref(false)
const templateBusy = ref(false)
const templateError = ref('')
async function placeTemplate(t: TemplateInfo) {
  if (!canWrite.value || templateBusy.value) return
  const dim = defaultSize.board
  const c = toolAt ?? centerWorld()
  templateBusy.value = true
  templateError.value = ''
  try {
    const res = await fromTemplate(bid.value, {
      template_id: t.id,
      id: newId(),
      x: clamp(snap(c.x - dim.w / 2, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
      y: clamp(snap(c.y - dim.h / 2, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
      w: dim.w,
      h: dim.h,
    })
    upsert([res.card])
    record({ kind: 'create', ids: [res.card.id] })
    templateOpen.value = false
    select([res.card.id])
    await focusCard(res.card.id)
    announce.value = `Papan ${t.title} dibuat dari template.`
  } catch (e) {
    templateError.value = e instanceof ApiError ? e.message : 'Papan gagal dibuat dari template. Coba lagi.'
  } finally {
    templateBusy.value = false
  }
}
async function toggleTemplate() {
  const b = board.value
  if (!b || b.is_root || !canWrite.value) return
  sheetOpen.value = false
  try {
    const res = await setTemplate(b.id, !b.is_template)
    board.value = { ...b, is_template: res.board.is_template }
    announce.value = res.board.is_template ? 'Papan ini sekarang template.' : 'Papan ini bukan template lagi.'
  } catch (e) {
    showToast(e instanceof ApiError ? e.message : 'Status template gagal diubah. Coba lagi.')
  }
}

const exportOpen = ref(false)
function openExport() {
  sheetOpen.value = false
  exportOpen.value = true
}

function openBoard(card: Card) {
  if (card.kind !== 'board' || !card.ref) return
  router.push({ name: 'whiteboard-board', params: { id: card.ref.id } })
}

// ---------------------------------------------------------------------------------------------------------------
// Status simpan dan antrean saat terputus

const pending = ref(0)
const saveError = ref('')
const sockState = ref<SocketState>('connecting')
// netDown: ada perubahan yang gagal terkirim karena jaringan atau backend tidak menjawab; menunggu di antrean.
const netDown = ref(false)
const offlineQueue: (() => Promise<unknown>)[] = []
// Teks pendek supaya bar atas tidak pindah baris saat terputus; kalimat lengkapnya ada di penanda tengah kanvas.
const saveLabel = computed(() =>
  sockState.value !== 'open' || netDown.value
    ? 'Terputus'
    : saveError.value
      ? 'Gagal disimpan'
      : pending.value > 0
        ? 'Menyimpan...'
        : 'Tersimpan',
)
const announce = ref('')

// Galat jaringan: fetch gagal (status 0) atau proxy menjawab tanpa backend (backend sedang di-restart).
function isNetworkError(e: unknown) {
  return e instanceof ApiError && (e.status === 0 || e.code === 'backend_unreachable')
}

// saving membungkus setiap tulisan REST. Galat jaringan tidak membuang perubahan: pekerjaannya masuk antrean dan
// diulang saat tersambung lagi (hasilnya datang lewat siaran changed). Galat lain memuat ulang papan dari server.
async function saving<T>(work: () => Promise<T>): Promise<T | undefined> {
  pending.value++
  try {
    const out = await work()
    saveError.value = ''
    return out
  } catch (e) {
    if (isNetworkError(e)) {
      netDown.value = true
      offlineQueue.push(work)
      scheduleFlush()
      return undefined
    }
    saveError.value = e instanceof ApiError ? e.message : 'Perubahan gagal disimpan. Periksa koneksi.'
    if (!(e instanceof ApiError) || e.status !== 409) load(true)
    throw e
  } finally {
    pending.value--
  }
}

// Antrean dicoba ulang dengan jeda sendiri (1, 2, 4, sampai 30 detik). Event online dan WebSocket yang bergabung
// ulang tetap mengirimnya lebih cepat, tetapi tidak selalu terjadi: galat jaringan sesaat yang tidak memutus
// WebSocket, atau event online yang datang sebelum jaringan benar-benar pulih, membuat antrean menggantung.
let flushTimer: ReturnType<typeof setTimeout> | undefined
let flushAttempt = 0
function scheduleFlush() {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = undefined
    flushQueue()
  }, reconnectDelay(flushAttempt++))
}
onBeforeUnmount(() => clearTimeout(flushTimer))

let flushing = false
async function flushQueue() {
  if (flushing) return
  flushing = true
  try {
    while (offlineQueue.length > 0) {
      const work = offlineQueue[0]!
      try {
        await work()
      } catch (e) {
        if (isNetworkError(e)) {
          scheduleFlush()
          return
        }
        // Perubahan yang ditolak setelah tersambung (mis. isi sudah diubah orang lain) tidak diulang; papan
        // dimuat ulang supaya sama dengan server.
        saveError.value = e instanceof ApiError ? e.message : 'Sebagian perubahan gagal disimpan.'
        load(true)
      }
      offlineQueue.shift()
    }
    netDown.value = false
    flushAttempt = 0
  } finally {
    flushing = false
  }
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (pending.value > 0 || dirtyNotes.size > 0 || offlineQueue.length > 0) e.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))

// ---------------------------------------------------------------------------------------------------------------
// Kolaborasi langsung (W2)

type Who = { id: number; name: string; color: number; tab?: string }
type Person = {
  id: number
  name: string
  avatar_id: string | null
  color: number
  idle: boolean
  tabs: number
  editing?: string
}

// Satu id per tab: kunci edit dimiliki pasangan pengguna dan tab, jadi dua tab akun yang sama bisa dibedakan.
const tabId = newId()
const people = shallowRef<Person[]>([])
const others = computed(() => people.value.filter((p) => p.id !== myId.value))
const cursors = ref<
  Record<string, { x: number; y: number; name: string; color: number; at: number; user: number }>
>({})
const remoteSel = ref<Record<number, { ids: string[]; who: Who }>>({})
const remoteLocks = ref<Record<string, Who>>({})
const remoteGrabs = ref<Record<string, Who>>({})
// Label sementara "Dipindah Nala" saat perubahan tata letak sendiri ditimpa orang lain dalam 2 detik.
const overwritten = ref<Record<string, { name: string; color: number }>>({})
const recentGeom = new Map<string, number>()

let socket: WbSocket | null = null

// Origin yang sama dengan halaman; wss di produksi (https), ws di dev.
function socketURL(): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${location.host}/api/whiteboard/ws`
}

function send(m: Record<string, unknown>) {
  socket?.send(m)
}

function sendJoin() {
  if (board.value) send({ t: 'join', board: board.value.id, last_seq: lastSeq, tab_id: tabId })
}

function nameOf(userId: number) {
  return people.value.find((p) => p.id === userId)?.name ?? 'orang lain'
}

function remoteFor(id: string): { color: number; label: string; strong: boolean } | null {
  const lock = remoteLocks.value[id]
  if (lock) {
    const same = lock.id === myId.value
    return {
      color: lock.color,
      label: same ? 'Kamu mengedit di tab lain' : `${lock.name} sedang mengedit`,
      strong: true,
    }
  }
  const grab = remoteGrabs.value[id]
  if (grab) return { color: grab.color, label: `${grab.name} sedang memindahkan`, strong: true }
  const ow = overwritten.value[id]
  if (ow) return { color: ow.color, label: `Dipindah ${ow.name}`, strong: false }
  const by = Object.values(remoteSel.value).filter((s) => s.who.id !== myId.value && s.ids.includes(id))
  if (by.length)
    return { color: by.at(-1)!.who.color, label: by.map((s) => s.who.name).join(', '), strong: false }
  return null
}

// Dialog: kartu yang sedang diedit dihapus orang lain, papan yang sedang dibuka dihapus, dan kunci di tab lain.
const deletedWhileEditing = ref<{ by: string; batch: string } | null>(null)
const boardGone = ref<{ by: string; batch: string } | null>(null)
const tabPrompt = ref<string | null>(null)
let deletingIds = new Set<string>()

function applyChanged(list: Card[], by?: number) {
  const now = Date.now()
  for (const c of list) {
    const local = byId.value.get(c.id)
    if (
      by &&
      by !== myId.value &&
      local &&
      (recentGeom.get(c.id) ?? 0) > now - 2000 &&
      (local.x !== c.x || local.y !== c.y)
    ) {
      overwritten.value = { ...overwritten.value, [c.id]: { name: nameOf(by), color: colorOf(by) } }
      setTimeout(() => (overwritten.value = omit(overwritten.value, c.id)), 2000)
    }
  }
  if (remoteMoves.value.size) {
    const m = new Map(remoteMoves.value)
    for (const c of list) m.delete(c.id)
    remoteMoves.value = m
  }
  upsert(list)
}

function omit<T>(obj: Record<string, T>, key: string): Record<string, T> {
  const out = { ...obj }
  delete out[key]
  return out
}

function colorOf(userId: number) {
  return people.value.find((p) => p.id === userId)?.color ?? (((userId % 8) + 8) % 8) + 1
}

// ---------------------------------------------------------------------------------------------------------------
// Ajak ke tampilanku (revisi 81). Hub meneruskan titik tengah layar (koordinat dunia) dan zoom pengaju, jadi layar
// dengan ukuran berbeda tetap melihat bagian yang sama. Pengikut berhenti sendiri saat menggeser, zoom, atau Escape.

const following = ref<Who | null>(null)
const leading = ref(false)
const followers = ref(0)
// Objek view terakhir dari pengaju; watch berjalan sesudah perubahan, jadi flag biasa sudah kembali saat dicek.
let remoteView: Viewport | null = null
let leadTimer: ReturnType<typeof setTimeout> | undefined
let leadSentAt = 0

function applyLeadView(m: Record<string, unknown>) {
  const x = Number(m.x)
  const y = Number(m.y)
  const z = clamp(Number(m.zoom), MIN_ZOOM, MAX_ZOOM)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
  // Langsung tanpa animasi: posisi datang sampai 10 kali per detik, dan animasi akan tertinggal dari pengaju.
  remoteView = { zoom: z, x: size.value.w / 2 - x * z, y: size.value.h / 2 - y * z }
  view.value = remoteView
}

function leadPayload() {
  const c = centerWorld()
  return { x: Math.round(c.x), y: Math.round(c.y), zoom: view.value.zoom }
}

function startLead() {
  if (state.value !== 'ok') return
  stopFollowing()
  send({ t: 'lead_start', ...leadPayload() })
  leading.value = true
  followers.value = 0
}

function stopLead() {
  if (!leading.value) return
  send({ t: 'lead_stop' })
  leading.value = false
  clearTimeout(leadTimer)
}

function stopFollowing() {
  if (!following.value) return
  following.value = null
  send({ t: 'unfollow' })
}

// Pengaju: posisi dikirim paling sering tiap 100 ms, dengan kiriman terakhir sesudah gerakan berhenti.
watch(view, () => {
  if (following.value && toRaw(view.value) !== remoteView) stopFollowing()
  if (!leading.value) return
  clearTimeout(leadTimer)
  const wait = Math.max(0, 100 - (Date.now() - leadSentAt))
  leadTimer = setTimeout(() => {
    leadSentAt = Date.now()
    send({ t: 'lead_view', ...leadPayload() })
  }, wait)
})

function onFollowEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || (e.target as HTMLElement | null)?.closest?.('dialog')) return
  stopFollowing()
}
watch(following, (f) => {
  if (f) window.addEventListener('keydown', onFollowEscape)
  else window.removeEventListener('keydown', onFollowEscape)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onFollowEscape)
  clearTimeout(leadTimer)
})

function onLeadMessage(m: Record<string, unknown>) {
  const who = m.user as Who | undefined
  switch (m.t) {
    case 'follow':
      if (!who) return
      if (following.value && following.value.id !== who.id)
        showToast(`${who.name} mengajak terakhir, sekarang kamu mengikutinya.`)
      leading.value = false
      following.value = who
      applyLeadView(m)
      return
    case 'lead_view':
      if (following.value) applyLeadView(m)
      return
    case 'lead_end':
      if (!following.value) return
      showToast(`${following.value.name} selesai mengajak. Tampilanmu tidak lagi mengikuti.`)
      following.value = null
      return
    case 'lead_taken': {
      const by = m.by as Who | undefined
      leading.value = false
      showToast(`${by?.name ?? 'Orang lain'} sekarang mengajak ke tampilannya.`)
      return
    }
    case 'lead_count':
      if (m.active === false) leading.value = false
      else followers.value = Number(m.n) || 0
      return
  }
}

function onSocketMessage(m: Record<string, unknown>) {
  if (historyOpen.value && HISTORY_EVENTS.has(String(m.t))) scheduleHistoryReload()
  if (typeof m.t === 'string' && (m.t.startsWith('lead_') || m.t === 'follow')) {
    onLeadMessage(m)
    return
  }
  switch (m.t) {
    case 'joined': {
      // Join ulang (pindah papan atau sambung ulang) melepas ajakan dan ikutan di server.
      following.value = null
      leading.value = false
      if (m.resync) load(true)
      else {
        if (Array.isArray(m.cards)) applyChanged(m.cards as Card[])
        if (Array.isArray(m.deleted)) removeLocal(m.deleted as string[])
        if (Array.isArray(m.connectors)) upsertConnectors(m.connectors as Connector[])
        if (Array.isArray(m.connectors_gone)) removeConnectors(m.connectors_gone as string[])
      }
      const locks: Record<string, Who> = {}
      for (const l of (m.locks as { card: string; user: Who }[]) ?? []) locks[l.card] = l.user
      remoteLocks.value = locks
      remoteGrabs.value = (m.grabs as Record<string, Who>) ?? {}
      // Setelah sambung ulang: kunci kartu yang sedang diedit diminta lagi, lalu antrean perubahan dikirim.
      if (editingId.value) send({ t: 'lock', card: editingId.value })
      flushQueue()
      return
    }
    case 'presence':
      people.value = (m.people as Person[]) ?? []
      return
    case 'person': {
      // Profil berubah (revisi 51): kartu orang pengguna itu ikut berubah tanpa memuat ulang papan.
      const p = m.person as PersonInfo
      if (cards.value.some((c) => c.kind === 'person' && (c.content as PersonContent).user_id === p.id))
        cards.value = cards.value.map((c) =>
          c.kind === 'person' && (c.content as PersonContent).user_id === p.id ? { ...c, person: p } : c,
        )
      return
    }
    case 'cursor': {
      const u = m.user as Who
      cursors.value = {
        ...cursors.value,
        [`${u.id}:${u.tab ?? ''}`]: {
          x: Number(m.x),
          y: Number(m.y),
          name: u.name,
          color: u.color,
          at: Date.now(),
          user: u.id,
        },
      }
      return
    }
    case 'select': {
      const u = m.user as Who
      remoteSel.value = { ...remoteSel.value, [u.id]: { ids: (m.ids as string[]) ?? [], who: u } }
      return
    }
    case 'grab_result':
      onGrabResult(m.granted as string[], m.denied as { id: string; user: Who }[])
      return
    case 'grabbed': {
      const next = { ...remoteGrabs.value }
      for (const id of m.ids as string[]) next[id] = m.user as Who
      remoteGrabs.value = next
      return
    }
    case 'moving': {
      const next = new Map(remoteMoves.value)
      for (const mv of m.moves as { id: string; x: number; y: number; w: number; h: number }[])
        next.set(mv.id, { ...mv, at: Date.now() })
      remoteMoves.value = next
      return
    }
    case 'released': {
      const g = { ...remoteGrabs.value }
      const mv = new Map(remoteMoves.value)
      for (const id of m.ids as string[]) {
        delete g[id]
        mv.delete(id)
      }
      remoteGrabs.value = g
      remoteMoves.value = mv
      return
    }
    case 'lock_denied': {
      const card = String(m.card)
      if (editingId.value === card) editingId.value = null
      if (m.missing) showToast('Kartu ini sudah tidak ada di papan.')
      else if (m.same_user) tabPrompt.value = card
      else showToast(`${(m.user as Who).name} sedang mengedit kartu ini.`)
      return
    }
    case 'lock_granted': {
      const card = String(m.card)
      if (tabPrompt.value === card || pendingForce === card) {
        pendingForce = null
        tabPrompt.value = null
        beginEdit(card)
      }
      return
    }
    case 'locked':
      remoteLocks.value = { ...remoteLocks.value, [String(m.card)]: m.user as Who }
      return
    case 'unlocked':
      remoteLocks.value = omit(remoteLocks.value, String(m.card))
      if (readonlyFor.value?.id === m.card) readonlyFor.value = null
      return
    case 'lock_release':
      // Tab lain milik akun yang sama minta kunci kartu ini: simpan dulu, lalu lepas.
      releaseForOtherTab(String(m.card))
      return
    case 'lock_lost':
      if (editingId.value === m.card) {
        flushNotes()
        editingId.value = null
        showToast('Kartu ini sekarang diedit di tab lain.')
      }
      return
    case 'draft': {
      const id = String(m.card)
      if (editingId.value !== id && byId.value.has(id))
        patchLocal(id, { content: m.content as Card['content'] })
      return
    }
    case 'changed':
      applyChanged(m.cards as Card[], Number(m.by))
      if (commentsFor.value && (m.cards as Card[]).some((c) => c.id === commentsFor.value))
        commentsReload.value++
      return
    case 'connectors':
      upsertConnectors(m.items as Connector[])
      return
    case 'connectors_gone':
      removeConnectors(m.ids as string[])
      return
    case 'moved': {
      const ids = m.ids as string[]
      if (editingId.value && ids.includes(editingId.value)) {
        dirtyNotes.delete(editingId.value)
        editingId.value = null
        showToast(`Kartu yang sedang kamu edit dipindah ke papan lain oleh ${String(m.by)}.`)
      }
      removeLocal(ids)
      removeConnectors((m.connectors_gone as string[]) ?? [])
      return
    }
    case 'deleted': {
      const ids = m.ids as string[]
      const mine = ids.every((id) => deletingIds.has(id))
      if (editingId.value && ids.includes(editingId.value) && !mine) {
        dirtyNotes.delete(editingId.value)
        editingId.value = null
        deletedWhileEditing.value = { by: String(m.by), batch: String(m.batch) }
      }
      removeLocal(ids)
      return
    }
    case 'board_deleted':
      boardGone.value = { by: String(m.by), batch: String(m.batch) }
      return
    case 'renamed':
      if (board.value?.id === m.board) applyTitle(String(m.title), Number(m.version))
      return
    case 'ink': {
      const u = m.user as Who
      remoteInk.value = {
        ...remoteInk.value,
        [u.id]: {
          points: m.points as number[],
          color: String(m.color),
          width: Number(m.width),
          at: Date.now(),
        },
      }
      return
    }
    case 'ink_end': {
      const u = m.user as Who
      // Dibiarkan sebentar sampai goresan tersimpannya datang lewat changed, supaya tidak berkedip.
      setTimeout(() => {
        const next = { ...remoteInk.value }
        delete next[u.id]
        remoteInk.value = next
      }, 600)
      return
    }
    case 'resync':
      load(true)
      return
    case 'denied':
      showToast(String(m.message))
      return
    case 'no_access':
      // Pesan hub hanya membawa id divisi; muat ulang lewat REST yang membawa nama divisi atau papan tujuan.
      if (!board.value || m.board === board.value.id) void load()
      return
    case 'board_missing':
      loadError.value = 'Papan ini sudah tidak ada. Mungkin sudah dipindah ke Tempat sampah.'
      state.value = 'error'
  }
}

onMounted(() => {
  socket = new WbSocket(socketURL(), {
    message: onSocketMessage,
    state: (s) => {
      sockState.value = s
      if (s !== 'open') {
        // Orang lain tidak terlihat selama terputus; daftar kembali saat join.
        cursors.value = {}
        people.value = people.value.filter((p) => p.id === myId.value)
      }
    },
    open: sendJoin,
    sessionEnded: () => notifyUnauthorized(),
    tooMany: () =>
      showToast('Terlalu banyak tab Whiteboard terbuka. Tutup sebagian, lalu muat ulang halaman ini.'),
  })
  socket.start()
  window.addEventListener('online', onOnline)
})

function onOnline() {
  socket?.retryNow()
  flushQueue()
}

// Kursor dikirim paling banyak 20 kali per detik, dalam koordinat dunia.
let lastCursor = 0
function onCanvasPointerMove(e: PointerEvent) {
  markActive()
  if (!canvas.value || e.pointerType === 'touch') return
  const now = performance.now()
  if (now - lastCursor < 50) return
  lastCursor = now
  const r = canvas.value.getBoundingClientRect()
  const w = toWorld(view.value, e.clientX - r.left, e.clientY - r.top)
  send({ t: 'cursor', x: Math.round(w.x), y: Math.round(w.y) })
}

const cursorList = computed<RemoteCursor[]>(() => {
  const now = Date.now()
  return Object.entries(cursors.value)
    .filter(
      ([, c]) =>
        c.user !== myId.value && now - c.at < 10000 && !people.value.find((p) => p.id === c.user)?.idle,
    )
    .map(([key, c]) => ({ key, name: c.name, user: c.user, color: c.color, x: c.x, y: c.y }))
})
// Kursor dan gerakan seret yang berhenti dibersihkan berkala; kartu orang yang putus di tengah seret kembali ke
// posisi tersimpan setelah 3 detik.
let sweepTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  sweepTimer = setInterval(() => {
    const now = Date.now()
    if ([...remoteMoves.value.values()].some((m) => now - m.at > 3000)) {
      remoteMoves.value = new Map([...remoteMoves.value].filter(([, m]) => now - m.at <= 3000))
    }
    cursors.value = Object.fromEntries(Object.entries(cursors.value).filter(([, c]) => now - c.at < 10000))
    if (Object.values(remoteInk.value).some((k) => now - k.at > 3000))
      remoteInk.value = Object.fromEntries(
        Object.entries(remoteInk.value).filter(([, k]) => now - k.at <= 3000),
      )
    checkIdle()
  }, 1000)
})

function follow(p: Person) {
  const c = Object.values(cursors.value)
    .filter((x) => x.user === p.id)
    .sort((a, b) => b.at - a.at)[0]
  if (!c) {
    showToast(`${p.name} belum menggerakkan kursor di papan ini.`)
    return
  }
  centerOn(c.x, c.y)
  announce.value = `Mengikuti ${p.name}.`
}

// Diam: tanpa gerak penunjuk, ketikan, atau tab tersembunyi selama 3 menit.
let lastInput = Date.now()
let idleSent = false
function markActive() {
  lastInput = Date.now()
  if (idleSent && !document.hidden) {
    idleSent = false
    send({ t: 'active' })
  }
}
function checkIdle() {
  const idle = document.hidden || Date.now() - lastInput > 180000
  if (idle && !idleSent) {
    idleSent = true
    send({ t: 'idle' })
  } else if (!idle && idleSent) {
    idleSent = false
    send({ t: 'active' })
  }
}

// Pilihan sendiri disiarkan supaya orang lain melihat bingkai warna kita.
let selectTimer: ReturnType<typeof setTimeout> | undefined
watch(selected, (s) => {
  if (!canWrite.value) return
  clearTimeout(selectTimer)
  selectTimer = setTimeout(() => send({ t: 'select', ids: [...s].slice(0, 500) }), 80)
})

// ---------------------------------------------------------------------------------------------------------------
// Buat, ubah isi, hapus

const toast = ref<{ text: string; batch?: string; board?: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined
function showToast(text: string, batch?: string, board?: string) {
  toast.value = { text, batch, board }
  announce.value = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = null), 8000)
}

const history: { undo: Step[]; redo: Step[] } = { undo: [], redo: [] }
const historyVersion = ref(0)
// Beberapa perubahan sebagai satu langkah undo (revisi 54b, mis. tambah lane: isi pool dan tingginya).
let batchBuf: Step[] | null = null
function record(step: Step) {
  if (batchBuf) {
    batchBuf.push(step)
    return
  }
  push(history, step)
  historyVersion.value++
}
function asOneStep(work: () => void) {
  batchBuf = []
  try {
    work()
  } finally {
    const steps = batchBuf
    batchBuf = null
    if (steps.length === 1) record(steps[0]!)
    else if (steps.length) record({ kind: 'batch', steps })
  }
}
// Sama, untuk kerja yang menunggu server (langkah garis dicatat sesudah jawaban server).
async function asOneStepAsync(work: () => Promise<void>) {
  batchBuf = []
  try {
    await work()
  } finally {
    const steps = batchBuf
    batchBuf = null
    if (steps.length === 1) record(steps[0]!)
    else if (steps.length) record({ kind: 'batch', steps })
  }
}
const canUndo = computed(() => historyVersion.value >= 0 && history.undo.length > 0)
const canRedo = computed(() => historyVersion.value >= 0 && history.redo.length > 0)

let placed = 0
// Kartu baru di titik dunia at (dari seret alat), atau di tengah layar dengan sedikit geser supaya kartu yang
// dibuat beruntun tidak menumpuk persis.
async function addCard(
  kind: CardKind,
  at?: { x: number; y: number },
  extra?: Card['content'],
  dim = defaultSize[kind],
) {
  if (!canWrite.value) return
  const c = at ?? centerWorld()
  const offset = at ? 0 : (placed++ % 5) * 24
  const input: NewCard = {
    id: newId(),
    kind,
    x: clamp(snap(c.x - dim.w / 2 + offset, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
    y: clamp(snap(c.y - dim.h / 2 + offset, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
    w: dim.w,
    h: dim.h,
    color: '',
  }
  if (kind === 'board') input.title = 'Papan tanpa judul'
  else input.content = extra ?? emptyContent(kind)
  try {
    const res = await saving(() => createCard(bid.value, input))
    if (!res) return
    upsert([res.card])
    record({ kind: 'create', ids: [res.card.id] })
    select([res.card.id])
    // Bentuk baru hanya dipilih: teksnya diketik dengan dobel klik, seperti di aplikasi diagram.
    if (kind !== 'link' && kind !== 'shape') startEdit(res.card.id)
    else focusCard(res.card.id)
    announce.value = `${kindLabel[kind]} baru ditambahkan.`
    return res.card
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

// Revisi 76: teks bebas, yaitu kartu Catatan tanpa latar, bingkai, dan bayangan dari klik dua kali di area kosong.
// Selama belum berisi, kartunya hanya ada di layar (id dari klien). Kartu baru dibuat di server saat teksnya pertama
// kali disimpan, dengan id yang sama supaya editor tidak dipasang ulang; teks bebas yang ditinggal kosong tidak pernah
// masuk papan maupun Tempat sampah.
const FREE_TEXT_STYLE: CardStyle = { bg: 'transparan', border: 'tanpa', shadow: 'tanpa' }
const FREE_TEXT = { w: 240, h: 48 }
const ghosts = new Set<string>()
let freeTextAt = 0

function addFreeText(clientX: number, clientY: number) {
  // Dobel ketuk di layar sentuh juga bisa memicu dblclick; satu teks bebas per dobel ketuk.
  if (!canWrite.value || penOn.value || !canvas.value || performance.now() - freeTextAt < 600) return
  freeTextAt = performance.now()
  if (editingId.value) void stopEdit()
  const r = canvas.value.getBoundingClientRect()
  const p = toWorld(view.value, clientX - r.left, clientY - r.top)
  const id = newId()
  const card: Card = {
    id,
    board_id: bid.value,
    kind: 'note',
    x: clamp(Math.round(p.x - 12), -COORD_LIMIT, COORD_LIMIT),
    y: clamp(Math.round(p.y - FREE_TEXT.h / 2), -COORD_LIMIT, COORD_LIMIT),
    ...FREE_TEXT,
    z: 0,
    color: null,
    content: emptyContent('note'),
    style: FREE_TEXT_STYLE,
    version: 0,
    content_version: 0,
    seq: 0,
    updated_by: myId.value,
    updated_at: '',
  }
  ghosts.add(id)
  cards.value = [...cards.value, card]
  editHint.value = null
  beginEdit(id)
  announce.value = 'Teks bebas: ketik teksnya. Ditinggal kosong, teks ini tidak disimpan.'
}

function commitFreeText(id: string, doc: PMNode) {
  const g = byId.value.get(id)
  if (!g) return
  ghosts.delete(id)
  const created = (async () => {
    try {
      const res = await saving(() =>
        createCard(bid.value, {
          id,
          kind: 'note',
          x: g.x,
          y: g.y,
          w: g.w,
          h: g.h,
          color: '',
          content: { doc },
          style: FREE_TEXT_STYLE,
        }),
      )
      if (!res) return
      upsert([res.card])
      // Satu langkah Urungkan untuk teks bebas baru; isi sesudahnya bagian dari kartu yang dibuat.
      record({ kind: 'create', ids: [id] })
      editBefore.delete(id)
      if (editingId.value === id) send({ t: 'lock', card: id })
    } catch {
      // Pesan galat sudah tampil di penanda simpan.
    }
  })()
  chains.set(id, created)
}

// Teks bebas yang belum pernah berisi dibuang dari layar saja; tidak ada yang perlu dihapus di server.
function dropEmptyFreeText(id: string) {
  if (!ghosts.has(id)) return false
  const doc = dirtyNotes.get(id)
  if (doc && plainText(doc).trim()) return false
  ghosts.delete(id)
  dirtyNotes.delete(id)
  editBefore.delete(id)
  removeLocal([id])
  return true
}

// Simpan isi per kartu berurutan: simpan berikutnya memakai content_version dari jawaban sebelumnya, jadi ketikan
// sendiri tidak pernah dianggap bentrok.
const chains = new Map<string, Promise<unknown>>()
const dirtyNotes = new Map<string, PMNode>()
let noteTimer: ReturnType<typeof setTimeout> | undefined

function queueContent(id: string, content: Card['content']) {
  const prev = chains.get(id) ?? Promise.resolve()
  pendingContent.set(id, (pendingContent.get(id) ?? 0) + 1)
  const next = prev
    .catch(() => undefined)
    .then(() => saveContent(id, content))
    .finally(() => {
      const n = (pendingContent.get(id) ?? 1) - 1
      if (n > 0) pendingContent.set(id, n)
      else pendingContent.delete(id)
    })
  chains.set(id, next)
  return next
}

// Mengembalikan content_version hasil simpan, untuk langkah undo yang menunggu versinya (recordContent).
async function saveContent(id: string, content: Card['content']): Promise<number | undefined> {
  const card = byId.value.get(id)
  if (!card) return
  try {
    const res = await saving(() => {
      const cur = byId.value.get(id) ?? card
      return patchCards(bid.value, [{ id, content, base_content_version: cur.content_version }])
    })
    if (res) upsert(res.cards)
    return res?.cards.find((c) => c.id === id)?.content_version
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) await keepAsCopy(card, content)
  }
}

// Isi kartu sudah diubah orang lain: ketikan disimpan sebagai kartu baru di sebelahnya, lalu papan dimuat ulang.
async function keepAsCopy(card: Card, content: Card['content']) {
  if (editingId.value === card.id) editingId.value = null
  dirtyNotes.delete(card.id)
  try {
    const res = await saving(() =>
      createCard(bid.value, {
        id: newId(),
        kind: card.kind,
        x: clamp(card.x + card.w + 16, -COORD_LIMIT, COORD_LIMIT),
        y: card.y,
        w: card.w,
        h: card.h,
        color: card.color ?? '',
        content,
      }),
    )
    saveError.value = ''
    await load(true)
    if (res) select([res.card.id])
    showToast('Kartu ini sudah diubah orang lain. Ketikanmu disimpan di kartu baru di sebelahnya.')
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

// Draf teks dikirim paling sering tiap 150 ms, supaya orang lain melihat teksnya berubah langsung.
const draftTimers = new Map<string, ReturnType<typeof setTimeout>>()
const draftLatest = new Map<string, Card['content']>()
function sendDraft(id: string, content: Card['content']) {
  draftLatest.set(id, content)
  if (draftTimers.has(id)) return
  draftTimers.set(
    id,
    setTimeout(() => {
      draftTimers.delete(id)
      send({ t: 'draft', card: id, content: draftLatest.get(id) })
    }, 150),
  )
}

function onNoteInput(id: string, doc: PMNode) {
  dirtyNotes.set(id, doc)
  if (!ghosts.has(id)) sendDraft(id, { doc })
  clearTimeout(noteTimer)
  noteTimer = setTimeout(flushNotes, 1500)
}

function flushNotes() {
  clearTimeout(noteTimer)
  for (const [id, doc] of dirtyNotes) {
    if (ghosts.has(id)) {
      // Teks bebas kosong tetap menunggu; yang sudah berisi dibuat di server.
      if (plainText(doc).trim()) {
        dirtyNotes.delete(id)
        commitFreeText(id, doc)
      }
      continue
    }
    dirtyNotes.delete(id)
    queueContent(id, { doc })
  }
}

// Teks judul berformat (revisi 49): doc null berarti teks polos tanpa format.
function onHeading(id: string, v: { text: string; doc: PMNode | null }) {
  const card = byId.value.get(id)
  if (!card) return
  queueContent(id, { ...v, level: (card.content as HeadingContent).level ?? 1 })
}

function onHeadingDraft(id: string, v: { text: string; doc: PMNode | null }) {
  const card = byId.value.get(id)
  if (card) sendDraft(id, { ...v, level: (card.content as HeadingContent).level ?? 1 })
}

// Keterangan, judul kolom, dan goresan gambar bebas: isi utuh, dijaga content_version seperti catatan. Goresan juga
// dikirim sebagai draf supaya orang lain melihat gambarnya bertambah langsung.
function onContent(id: string, content: Card['content']) {
  patchLocal(id, { content })
  return queueContent(id, content)
}

async function onTable(id: string, op: TableOp) {
  try {
    const res = await saving(() => tableOp(bid.value, id, op))
    if (res) upsert([res.card])
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) showToast(e.message)
  }
}

async function onRenameRef(id: string, title: string) {
  const card = byId.value.get(id)
  if (!card?.ref) return
  const ref = card.ref
  try {
    const res = await saving(() => renameBoard(ref.id, title, ref.version))
    if (res) patchLocal(id, { ref: { ...ref, title: res.board.title, version: res.board.version } })
  } catch {
    // Pesan galat sudah tampil di penanda simpan; 409 berarti papan baru diganti judulnya oleh orang lain.
    load(true)
  }
}

// Kebalikan operasi checklist, untuk undo: dihitung dari isi sebelum operasi.
function checklistInverse(before: ChecklistContent, op: ChecklistOp): ChecklistOp | null {
  switch (op.op) {
    case 'title':
      return { op: 'title', text: before.title, doc: before.title_doc ?? null }
    case 'add':
      return { op: 'remove', item_id: op.item_id }
    case 'remove': {
      const i = before.items.findIndex((it) => it.id === op.item_id)
      const it = before.items[i]
      return it ? { op: 'add', item_id: it.id, text: it.text, index: i, doc: it.doc ?? null } : null
    }
    case 'set': {
      const it = before.items.find((x) => x.id === op.item_id)
      if (!it) return null
      return {
        op: 'set',
        item_id: it.id,
        text: op.text === undefined ? undefined : it.text,
        doc: op.text === undefined ? undefined : (it.doc ?? null),
        done: op.done === undefined ? undefined : it.done,
      }
    }
    case 'move': {
      const i = before.items.findIndex((it) => it.id === op.item_id)
      return i < 0 ? null : { op: 'move', item_id: op.item_id, index: i }
    }
  }
}

async function onChecklist(id: string, op: ChecklistOp, recordStep = true) {
  const before = byId.value.get(id)?.content as ChecklistContent | undefined
  try {
    const res = await saving(() => checklistOp(bid.value, id, op))
    if (!res) return
    upsert([res.card])
    const inv = before && recordStep ? checklistInverse(before, op) : null
    if (inv) record({ kind: 'checklist', id, ops: { undo: inv, redo: op } })
  } catch {
    // Papan sudah dimuat ulang oleh saving().
  }
}

// Kunci lunak: membuka editor mengambil kunci kartu itu. Kartu yang dikunci orang lain tidak dibuka; kartu yang
// dikunci tab lain milik akun sendiri menawarkan "Edit di sini".
const editBefore = new Map<
  string,
  { content: Card['content']; version: number; x: number; y: number; h: number }
>()
let pendingForce: string | null = null

// Petunjuk posisi kursor dari dobel klik, dipakai editor yang dibuka (kosong untuk Enter dan tombol Ubah isi).
const editHint = ref<(CaretHint & { id: string }) | null>(null)
// Kartu yang dikunci orang lain dan dibuka hanya baca (dobel klik): teksnya tetap berubah langsung lewat draf.
const readonlyFor = ref<{ id: string; name: string } | null>(null)
watch(selected, (s) => {
  if (readonlyFor.value && !s.has(readonlyFor.value.id)) readonlyFor.value = null
})

function startEdit(id: string, hint?: CaretHint) {
  const kind = byId.value.get(id)?.kind
  if (!canWrite.value || kind === 'link' || kind === 'drawing') return
  const lock = remoteLocks.value[id]
  if (lock) {
    if (lock.id === myId.value) tabPrompt.value = id
    else {
      select([id])
      readonlyFor.value = { id, name: lock.name }
      announce.value = `Hanya baca: ${lock.name} sedang mengedit kartu ini.`
    }
    return
  }
  editHint.value = hint ? { ...hint, id } : null
  send({ t: 'lock', card: id })
  beginEdit(id)
}

function beginEdit(id: string) {
  select([id])
  focusedId.value = id
  editingId.value = id
  const card = byId.value.get(id)
  if (card)
    editBefore.set(id, {
      content: card.content,
      version: card.content_version,
      x: card.x,
      y: card.y,
      h: card.h,
    })
}

function editHere() {
  const id = tabPrompt.value
  if (!id) return
  pendingForce = id
  send({ t: 'lock', card: id, force: true })
}

let lockBeat: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  // Detak kunci tiap 10 detik; tanpa detak 30 detik server melepasnya (koneksi setengah mati).
  lockBeat = setInterval(() => {
    if (editingId.value) send({ t: 'lock', card: editingId.value })
    if (penObject.value) send({ t: 'lock', card: penObject.value })
  }, 10000)
})

// Kartu yang editornya baru ditutup: simpan terakhir editor (saat dilepas dari DOM, sesudah editingId kosong) masih
// bagian sesi edit, bukan langkah undo sendiri, supaya finishEdit mencatat sesi itu utuh dalam satu langkah.
const finishing = new Set<string>()
async function finishEdit(id: string) {
  finishing.add(id)
  try {
    flushNotes()
    await nextTick()
    await (chains.get(id) ?? Promise.resolve()).catch(() => undefined)
  } finally {
    finishing.delete(id)
  }
  send({ t: 'unlock', card: id })
  const before = editBefore.get(id)
  editBefore.delete(id)
  let after = byId.value.get(id)
  const steps: Step[] = []
  if (
    before &&
    after &&
    after.content_version !== before.version &&
    after.kind !== 'checklist' &&
    after.kind !== 'board' &&
    !actionEdited((after.content as ShapeContent).shape)
  ) {
    steps.push({
      kind: 'content',
      id,
      before: before.content,
      after: after.content,
      version: after.content_version,
    })
  }
  // Kelas UML (revisi 57d2): ukur sekali lagi di tampilan baca (bisa beda sedikit dari editor), lalu tinggi sesi edit
  // ini masuk langkah yang sama dengan isinya.
  if (before && isClassCard(after)) {
    const h = !after!.locked ? classHeight(id) : null
    if (h && h !== after!.h) patchClassHeight(after!, h)
    after = byId.value.get(id)
    if (after && after.h !== before.h)
      steps.push({
        kind: 'layout',
        cards: [
          {
            id,
            before: { x: before.x, y: before.y, h: before.h },
            after: { x: after.x, y: after.y, h: after.h },
          },
        ],
      })
  }
  if (steps.length === 1) record(steps[0]!)
  else if (steps.length) record({ kind: 'batch', steps })
}

async function stopEdit() {
  const id = editingId.value
  editingId.value = null
  if (!id) return
  if (dropEmptyFreeText(id)) {
    canvas.value?.focus({ preventScroll: true })
    return
  }
  finishEdit(id)
  await focusCard(id)
}

async function releaseForOtherTab(id: string) {
  if (editingId.value !== id) {
    send({ t: 'unlock', card: id })
    return
  }
  editingId.value = null
  await finishEdit(id)
  showToast('Kartu ini sekarang diedit di tab lain.')
}

async function deleteIds(ids: string[]) {
  deletingIds = new Set(ids)
  try {
    return await saving(() => deleteCards(bid.value, ids))
  } finally {
    setTimeout(() => (deletingIds = new Set()), 2000)
  }
}

async function removeSelected() {
  if (!canWrite.value || selected.value.size === 0) return
  if (anyLocked.value) {
    lockedToast()
    return
  }
  const ids = [...selected.value]
  if (editingId.value && ids.includes(editingId.value)) editingId.value = null
  const boards = ids.filter((id) => byId.value.get(id)?.kind === 'board').length
  try {
    const res = await deleteIds(ids)
    if (!res) return
    removeLocal(ids)
    record({ kind: 'delete', ids, batch: res.batch })
    showToast(
      `${ids.length} kartu dipindah ke Tempat sampah${boards ? `, termasuk ${boards} papan beserta isinya` : ''}.`,
      res.batch,
    )
    canvas.value?.focus()
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

async function undoDelete() {
  const batch = toast.value?.batch
  if (!batch) return
  toast.value = null
  try {
    await saving(() => restoreBatch(batch))
    await load(true)
    announce.value = 'Kartu dipulihkan.'
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

function restoreFrom(info: { batch: string } | null) {
  if (info) restoreDeleted(info.batch)
}

// Tombol Aksi di bar pilihan membuka menu yang sama dengan klik kanan (revisi 52), di bawah tombolnya.
function openBarMenu(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement
  if (menu.value?.opener === el) {
    closeMenu(true)
    return
  }
  const r = el.getBoundingClientRect()
  openMenu(r.left, r.bottom + 4, el, true)
}

// Palet warna bar pilihan: kotak warna kartu, Tanpa latar (gaya revisi 50), dan Gaya lainnya (panel gaya).
const cardSwatch: Record<string, string> = {
  '': 'var(--color-surface)',
  abu: 'var(--color-requested-bg)',
  hijau: 'var(--color-progress-bg)',
  kuning: 'var(--color-ready-bg)',
  biru: 'var(--color-completed-bg)',
  krem: 'var(--color-tag)',
  merah: 'var(--color-danger-bg)',
}
const cardColorOptions = computed(() =>
  colors.map((c) => ({
    value: c.value ?? '',
    label: `Warna ${c.label.toLowerCase()}`,
    swatch: cardSwatch[c.value ?? ''],
  })),
)
const penOptions = computed(() =>
  penColors.map((c) => ({ value: c.value, label: `Coretan ${c.label}`, swatch: c.css })),
)
const allClear = computed(
  () =>
    selCards.value.length > 0 && selCards.value.every((c) => !colorable(c) || c.style?.bg === 'transparan'),
)
const colorExtras = computed(() => [
  {
    id: 'tanpa-latar',
    label: 'Tanpa latar',
    pressed: allClear.value,
    run: () => applyStyle({ bg: allClear.value ? '' : 'transparan' }),
  },
  { id: 'gaya', label: 'Gaya lainnya...', run: () => (stylePanelOpen.value = true) },
])
// Memilih warna juga mengembalikan latar kartu yang tadinya tanpa latar, supaya warnanya terlihat.
function pickCardColor(v: string) {
  setColor(v)
  if (selCards.value.some((c) => c.style?.bg === 'transparan')) applyStyle({ bg: '' })
}

async function restoreDeleted(batch: string) {
  deletedWhileEditing.value = null
  boardGone.value = null
  try {
    await saving(() => restoreBatch(batch))
    await load(true)
    announce.value = 'Dipulihkan dari Tempat sampah.'
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

const selectionColor = computed<string>(() => {
  const list = [...selected.value].map((id) => byId.value.get(id)?.color ?? '')
  return list.length && list.every((c) => c === list[0]) ? (list[0] ?? '') : 'campuran'
})

// applyLayout mengubah tata letak beberapa kartu sekaligus dan mencatatnya untuk undo.
function applyLayout(changes: { id: string; after: Geo }[]) {
  const entries: { id: string; before: Geo; after: Geo }[] = []
  const patches: CardPatch[] = []
  const now = Date.now()
  for (const ch of changes) {
    const c = byId.value.get(ch.id)
    if (!c) continue
    const keys = Object.keys(ch.after) as (keyof Geo)[]
    entries.push({ id: ch.id, before: geo(c, keys), after: ch.after })
    patchLocal(ch.id, ch.after as Partial<Card>)
    recentGeom.set(ch.id, now)
    const p: CardPatch = { id: ch.id }
    for (const k of keys) {
      const v = ch.after[k]
      if (k === 'color') p.color = (v as CardColor | null) ?? ''
      else (p as Record<string, unknown>)[k] = v
    }
    patches.push(p)
  }
  if (entries.length) record({ kind: 'layout', cards: entries })
  sendGeometry(patches)
}

function setColor(value: string) {
  if (!canWrite.value || value === 'campuran') return
  const color = (value || null) as CardColor | null
  applyLayout([...selected.value].map((id) => ({ id, after: { color } })))
}

async function sendGeometry(patches: CardPatch[]) {
  if (patches.length === 0) return
  try {
    const res = await saving(() => patchCards(bid.value, patches))
    if (res) upsert(res.cards)
  } catch {
    // Papan sudah dimuat ulang oleh saving().
  }
}

function align(kind: string) {
  if (anyLocked.value) {
    lockedToast()
    return
  }
  const groups = units([...selected.value], cards.value, groupScope.value)
  const out = arrange(groups, kind as AlignKind)
  if (!out.size) return
  applyLayout([...out].map(([id, pos]) => ({ id, after: pos })))
  announce.value = `${groups.length} kartu atau grup dirapikan.`
}

// ---------------------------------------------------------------------------------------------------------------
// Revisi 50: grup, kunci posisi, gaya kartu, menu klik kanan, dan alat gambar

// Grup yang sedang dimasuki lewat dobel klik; klik di dalamnya memilih satu tingkat di bawahnya. Escape keluar.
const groupScope = ref<string[]>([])
watch(bid, () => (groupScope.value = []))

function unitIds(id: string): string[] {
  const c = byId.value.get(id)
  return c ? unitOf(c, cards.value, groupScope.value) : [id]
}

// Dobel klik pada kartu bergrup masuk satu tingkat ke grupnya dan memilih kartu itu (atau subgrupnya), bukan membuka
// editor. Dobel klik berikutnya baru mengedit. Mengembalikan true bila masuk grup.
function enterGroup(card: Card): boolean {
  const p = card.group_ids ?? []
  const s = groupScope.value
  const inside = s.every((g, i) => p[i] === g)
  const depth = inside ? s.length : 0
  if (p.length <= depth) return false
  groupScope.value = [...p.slice(0, depth + 1)]
  select(unitOf(card, cards.value, groupScope.value))
  focusedId.value = card.id
  announce.value = 'Masuk ke grup. Klik memilih satu anggota; Escape untuk keluar.'
  return true
}

function exitGroup() {
  const s = groupScope.value
  const member = cards.value.find((c) => s.every((g, i) => c.group_ids?.[i] === g))
  groupScope.value = s.slice(0, -1)
  if (member) select(unitOf(member, cards.value, groupScope.value))
  announce.value = 'Keluar dari grup.'
}

// Bingkai grup yang terpilih utuh, mengikuti seret yang sedang berjalan.
const groupFrames = computed(() => {
  const out: Rect[] = []
  const depth = groupScope.value.length
  const seen = new Set<string>()
  for (const id of selected.value) {
    const c = shownById.value.get(id)
    const g = c?.group_ids?.[depth]
    if (!c || !g || seen.has(g)) continue
    seen.add(g)
    const members = shownCards.value
      .filter((m) => m.group_ids?.[depth] === g)
      .map((m) => (dragged(m) ? { ...m, x: m.x + dragOffset.value.dx, y: m.y + dragOffset.value.dy } : m))
    const b = bounds(members)
    if (b) out.push({ x: b.x - 8, y: b.y - 8, w: b.w + 16, h: b.h + 16 })
  }
  return out
})

const selCards = computed(() => [...selected.value].flatMap((id) => byId.value.get(id) ?? []))
const anyLocked = computed(() => selCards.value.some((c) => c.locked))

function lockedToast(n = selCards.value.filter((c) => c.locked).length) {
  showToast(
    `${n} kartu terkunci. Buka kunci dulu (${keyLabel('lock')}) untuk memindah, mengubah ukuran, memutar, atau menghapusnya.`,
  )
}

function groupSelected() {
  if (!canWrite.value) return
  const ids = [...selected.value]
  const map = groupPaths(ids, cards.value, newId())
  if (!map) {
    showToast(
      ids.length < 2
        ? 'Pilih minimal dua kartu untuk dijadikan grup.'
        : 'Grup bersarang paling dalam 8 tingkat.',
    )
    return
  }
  applyLayout([...map].map(([id, g]) => ({ id, after: { group_ids: g } })))
  announce.value = `${map.size} kartu dijadikan satu grup.`
}

function ungroupSelected() {
  if (!canWrite.value) return
  const map = ungroupPaths([...selected.value], cards.value, groupScope.value)
  if (!map.size) return
  applyLayout([...map].map(([id, g]) => ({ id, after: { group_ids: g } })))
  announce.value = 'Grup dipisahkan.'
}

function toggleLock() {
  if (!canWrite.value || !selCards.value.length) return
  const lock = !selCards.value.every((c) => c.locked)
  applyLayout(selCards.value.map((c) => ({ id: c.id, after: { locked: lock } })))
  announce.value = lock
    ? `Posisi ${selCards.value.length} kartu dikunci.`
    : `Kunci posisi ${selCards.value.length} kartu dibuka.`
}

// Gaya: salin dari kartu pertama yang dipilih, tempel ke semua kartu terpilih (hanya bagian yang berlaku untuk jenis
// kartu tujuan). Warna kartu ikut, kecuali untuk bentuk, gambar, dan gambar bebas yang punya warna sendiri.
const copiedStyle = ref<{ style: CardStyle; color: CardColor | null } | null>(null)
const colorable = (c: Card) => c.kind !== 'shape' && c.kind !== 'image' && c.kind !== 'drawing'
function copyStyle() {
  const c = selCards.value[0]
  if (!c) return
  copiedStyle.value = { style: { ...(c.style ?? {}) }, color: c.color }
  announce.value = 'Gaya kartu disalin.'
}
function pasteStyleSel() {
  const s = copiedStyle.value
  if (!canWrite.value || !s || !selCards.value.length) return
  applyLayout(
    selCards.value.map((c) => ({
      id: c.id,
      after: { style: pasteStyle(c.style, s.style, c.kind), ...(colorable(c) ? { color: s.color } : {}) },
    })),
  )
  announce.value = `Gaya ditempel ke ${selCards.value.length} kartu.`
}
const stylePanelOpen = ref(false)
function applyStyle(patch: Partial<Record<StyleKey, string | number>>) {
  applyLayout(
    selCards.value.map((c) => {
      const keys = styleKeys(c.kind)
      const next: Record<string, unknown> = { ...(c.style ?? {}) }
      for (const [k, v] of Object.entries(patch)) if (keys.includes(k as StyleKey)) next[k] = v
      return { id: c.id, after: { style: normalize(next as CardStyle) } }
    }),
  )
}

// Urutan tumpuk: paling depan dan paling belakang melompati semuanya; maju dan mundur melewati satu lapis lain.
// Kartu dihitung bersama garis yang urutannya manual (garis otomatis menempel di kartunya, bukan lapis sendiri).
// Garis terpilih (tanpa kartu terpilih) memakai pintasan dan menu yang sama.
function reorder(kind: StackKind) {
  if (!canWrite.value) return
  if (!selCards.value.length) {
    if (selectedConnector.value) reorderLine(selectedConnector.value, kind)
    return
  }
  const manual = new Set(connectors.value.filter((c) => c.z !== null).map((c) => c.id))
  const order = layerOrder.value.filter((l) => !l.line || manual.has(l.id))
  const out = restack(order, selected.value, kind).map((r) => ({ id: r.id, after: { z: r.z } }))
  applyLayout(out)
  announce.value =
    kind === 'front'
      ? 'Dibawa ke paling depan.'
      : kind === 'back'
        ? 'Dikirim ke paling belakang.'
        : kind === 'forward'
          ? 'Maju satu lapis.'
          : 'Mundur satu lapis.'
}

// Urutan garis (revisi 53): disimpan sebagai z manual; Otomatis mengembalikannya ke atas kartu ujung paling depan.
function reorderLine(id: string, kind: StackKind) {
  const r = restack(layerOrder.value, new Set([id]), kind)[0]
  if (r) void setLineZ(id, r.z)
  announce.value =
    kind === 'front'
      ? 'Garis dibawa ke paling depan.'
      : kind === 'back'
        ? 'Garis dikirim ke paling belakang.'
        : kind === 'forward'
          ? 'Garis maju satu lapis.'
          : 'Garis mundur satu lapis.'
}

async function setLineZ(id: string, z: number | null, track = true) {
  const c = connectors.value.find((x) => x.id === id)
  if (!c || !canWrite.value || c.z === z) return
  if (track) record({ kind: 'lineZ', id, before: c.z, after: z })
  upsertConnectors([{ ...c, z }])
  try {
    const res = await saving(() => updateConnector(bid.value, id, z === null ? { z_auto: true } : { z }))
    if (res) upsertConnectors([res.connector])
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

function lineMenu(): MenuItem[] {
  const id = selectedConnector.value
  const c = id ? connectors.value.find((x) => x.id === id) : null
  if (!id || !c) return []
  const out: MenuItem[] = [
    { id: 'lineStyle', label: 'Gaya garis', key: 'Enter', run: () => (connectorIds.value = [id]) },
  ]
  if (canWrite.value)
    out.push(
      {
        id: 'urutan',
        label: 'Urutan',
        children: [
          mi('front', 'Paling depan'),
          mi('forward', 'Maju'),
          mi('backward', 'Mundur'),
          mi('back', 'Paling belakang'),
          {
            id: 'lineAuto',
            label: 'Otomatis, di atas kartu ujung',
            checked: c.z === null,
            run: () => void setLineZ(id, null),
          },
        ],
      },
      {
        id: 'lineRemove',
        label: 'Hapus garis',
        key: 'Delete',
        danger: true,
        run: () => {
          void onConnectorRemove(id)
          selectedConnector.value = null
        },
      },
    )
  return out
}

function matchSize(kind: 'w' | 'h' | 'wh') {
  const list = selCards.value.filter((c) => c.kind !== 'drawing')
  const ref = list[0]
  if (!canWrite.value || !ref || list.length < 2) return
  if (anyLocked.value) {
    lockedToast()
    return
  }
  applyLayout(
    list.slice(1).map((c) => ({
      id: c.id,
      after: kind === 'w' ? { w: ref.w } : kind === 'h' ? { h: ref.h } : { w: ref.w, h: ref.h },
    })),
  )
  announce.value = `Ukuran ${list.length - 1} kartu disamakan dengan kartu yang pertama dipilih.`
}

function tidySelected() {
  if (!canWrite.value) return
  if (anyLocked.value) {
    lockedToast()
    return
  }
  const groups = units([...selected.value], cards.value, groupScope.value)
  applyLayout([...tidy(groups)].map(([id, pos]) => ({ id, after: pos })))
  announce.value = `${groups.length} kartu atau grup dirapikan menjadi grid.`
}

// Putar dan balik bentuk: perubahan isi dengan langkah undo.
function shapeChange(change: (s: ShapeContent) => ShapeContent) {
  const list = selCards.value.filter((c) => c.kind === 'shape')
  for (const c of list) {
    const after = change(c.content as ShapeContent)
    record({ kind: 'content', id: c.id, before: c.content, after, version: c.content_version + 1 })
    onContent(c.id, after)
  }
}
function rotate90() {
  if (!canWrite.value) return
  if (selCards.value.some((c) => c.kind === 'shape' && c.locked)) {
    lockedToast()
    return
  }
  shapeChange((s) => ({ ...s, rotation: ((s.rotation || 0) + 90) % 360 }))
  announce.value = 'Bentuk diputar 90 derajat.'
}
function flip(axis: 'x' | 'y') {
  if (!canWrite.value) return
  shapeChange((s) => (axis === 'x' ? { ...s, flip_x: !s.flip_x } : { ...s, flip_y: !s.flip_y }))
  announce.value = axis === 'x' ? 'Bentuk dibalik mendatar.' : 'Bentuk dibalik tegak.'
}

// Activation bar yang dilepas di atas lifeline menempel di garis tengahnya (revisi 54d); ikut langkah undo geserannya.
function snapActivations(
  changes: { id: string; after: Geo }[],
  moving: Set<string>,
  wasCarried: Set<string>,
) {
  const lifes = shownCards.value.filter(
    (c) =>
      !moving.has(c.id) && ['uml_lifeline', 'uml_lifeline_actor'].includes(shapeKinds.value.get(c.id) ?? ''),
  )
  if (!lifes.length) return
  for (const ch of changes) {
    if (wasCarried.has(ch.id) || shapeKinds.value.get(ch.id) !== 'uml_activation') continue
    const c = shownById.value.get(ch.id)
    if (!c) continue
    const cx = (ch.after.x ?? c.x) + c.w / 2
    const cy = (ch.after.y ?? c.y) + c.h / 2
    const l = lifes.find(
      (x) => Math.abs(x.x + x.w / 2 - cx) <= Math.max(40, x.w / 2) && cy >= x.y && cy <= x.y + x.h,
    )
    if (l) ch.after = { ...ch.after, x: Math.round(l.x + l.w / 2 - c.w / 2) }
  }
}

// Kartu yang dilepas seluruhnya di dalam wadah yang digambar di atasnya dinaikkan ke depan, supaya terlihat dan
// menjadi anggota wadah itu (revisi 54b). Ikut langkah undo yang sama dengan geserannya.
function raiseIntoContainers(
  changes: { id: string; after: Geo }[],
  moving: Set<string>,
  wasCarried: Set<string>,
) {
  const containers = shownCards.value.filter(
    (c) => c.kind === 'shape' && isContainer(c.content as ShapeContent) && !moving.has(c.id),
  )
  if (!containers.length) return
  let top = Math.max(...cards.value.map((c) => c.z))
  for (const ch of changes) {
    if (wasCarried.has(ch.id)) continue
    const c = shownById.value.get(ch.id)
    if (!c || c.column_id) continue
    const box = rotatedBounds(
      { x: ch.after.x ?? c.x, y: ch.after.y ?? c.y, w: c.w, h: c.h },
      rotations.value.get(c.id) ?? 0,
    )
    const into = containersAt(box, containers, moving)[0]
    if (into && c.z <= into.z) ch.after = { ...ch.after, z: ++top }
  }
}

// Titik belok garis yang ujungnya ikut terseret (revisi 55). Garis beranchor (revisi 53) tidak disentuh: pemetaan
// elastis sudah memindahkannya, dan undo geser kartu mengembalikannya dalam langkah yang sama. Sebelumnya titik belok
// juga digeser di sini, jadi garis beranchor bergeser dua kali dan geseran kedua tidak ikut undo. Garis lama tanpa
// anchor diberi anchor dari posisi ujung sebelum geser, tanpa langkah undo karena tampilannya tidak berubah.
function anchorBends(moved: Set<string>, dx: number, dy: number) {
  const centerBefore = (id: string | null, e: { x?: number; y?: number }): [number, number] => {
    // Posisi tersimpan sudah posisi baru (applyLayout); geomMap bisa masih memuat geser seret sementara.
    const b = id ? byId.value.get(id) : undefined
    if (!b) return [e.x ?? 0, e.y ?? 0]
    const k = id && moved.has(id) ? 1 : 0
    return [b.x + b.w / 2 - dx * k, b.y + b.h / 2 - dy * k]
  }
  for (const c of connectors.value) {
    if (!c.geometry.points.length || c.geometry.anchor) continue
    if (!(c.from && moved.has(c.from)) && !(c.to && moved.has(c.to))) continue
    const anchor: [[number, number], [number, number]] = [
      centerBefore(c.from, c.geometry.from),
      centerBefore(c.to, c.geometry.to),
    ]
    void onConnectorUpdate(c.id, { geometry: { ...c.geometry, anchor } }, false)
  }
}

// Jadikan papan baru: kartu papan baru di pojok kiri atas pilihan, lalu pilihan dipindah ke dalamnya.
async function boardFromSelection() {
  if (!canWrite.value) return
  if (anyLocked.value) {
    showToast(
      `Pilihan berisi kartu terkunci. Buka kunci dulu (${keyLabel('lock')}), lalu jadikan papan baru.`,
    )
    return
  }
  const ids = [...selected.value]
  const b = bounds(selCards.value)
  if (!b || !ids.length) return
  const dim = defaultSize.board
  const card = await addCard('board', { x: b.x + dim.w / 2, y: b.y + dim.h / 2 })
  if (card?.ref) await moveTo(ids, card.ref.id, card.ref.title)
}

function copyCardLink() {
  const id = [...selected.value][0]
  if (!id || !board.value) return
  const href = router.resolve({
    name: 'whiteboard-board',
    params: { id: board.value.id },
    query: { kartu: id },
  }).href
  navigator.clipboard
    ?.writeText(new URL(href, location.origin).toString())
    .then(() => (announce.value = 'Tautan kartu disalin.'))
    .catch(() => showToast('Tautan tidak bisa disalin di browser ini.'))
  announce.value = 'Tautan kartu disalin.'
}

function zoomToSelection() {
  const list = selCards.value.map((c) => shownById.value.get(c.id) ?? c)
  if (!list.length) return
  const phone = size.value.w < 768
  view.value = fitView(
    list,
    size.value.w,
    size.value.h,
    phone ? FIT_TOP_PHONE : 48,
    phone ? FIT_BOTTOM_PHONE : 48,
  )
}

function selectSameKind() {
  const kinds = new Set(selCards.value.map((c) => c.kind))
  const ids = cards.value.filter((c) => kinds.has(c.kind)).map((c) => c.id)
  select(ids)
  announce.value = `${ids.length} kartu sejenis terpilih.`
}

function cutSelection() {
  if (!canWrite.value || !selected.value.size) return
  if (anyLocked.value) {
    lockedToast()
    return
  }
  copySelection()
  void removeSelected()
}

function pasteHere(at?: { x: number; y: number }) {
  if (!canWrite.value) return
  const read = navigator.clipboard?.readText?.()
  if (!read) {
    void pasteText(clipMemory, false, at)
    return
  }
  read
    .then((t) => pasteText(t.startsWith(CLIP_PREFIX) ? t : clipMemory, false, at))
    .catch(() => pasteText(clipMemory, false, at))
}

function toggleGrid() {
  gridOn.value = !gridOn.value
  announce.value = gridOn.value ? 'Grid tampil.' : 'Grid disembunyikan.'
}
function toggleSnap() {
  snapOn.value = !snapOn.value
  announce.value = snapOn.value ? 'Snap ke grid menyala.' : 'Snap ke grid mati.'
}

// Gambar dan berkas: ganti, potong, posisi dan zoom, lihat ukuran penuh, unduh.
const imageDialog = ref<{ mode: 'view' | 'crop' | 'frame'; id: string } | null>(null)
const imageCard = computed(() => (imageDialog.value ? (byId.value.get(imageDialog.value.id) ?? null) : null))
const replaceInput = ref<HTMLInputElement | null>(null)
let replaceTarget: string | null = null
const only = computed(() => (selCards.value.length === 1 ? selCards.value[0] : undefined))

function pickReplace() {
  if (!only.value || !canWrite.value) return
  replaceTarget = only.value.id
  replaceInput.value?.click()
}
function onReplacePicked(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  el.value = ''
  if (f && replaceTarget) void replaceCardFile(replaceTarget, f)
}

// Gambar bingkai (revisi 57b). Isi dan ganti memakai jalur Ganti berkas (undo lewat file_id); lepas juga langkah
// file_id, jadi undo setelah berkasnya dibersihkan job harian ditolak server dan dilewati dengan pesan (applyStep).
const imagePan = ref<string | null>(null)
watch(selected, (s) => {
  if (imagePan.value && !s.has(imagePan.value)) imagePan.value = null
})
function setFrameFit(id: string, fit: 'cover' | 'contain') {
  const c = byId.value.get(id)
  if (!c) return
  recordContent(id, {
    ...(c.content as ShapeContent),
    image: { ...frameImage(c.content as ShapeContent), fit },
  })
  announce.value = fit === 'cover' ? 'Gambar mengisi penuh bingkai.' : 'Gambar dimuat utuh di bingkai.'
}
function detachFrameImage(id: string) {
  const c = byId.value.get(id)
  if (!c?.file || !canWrite.value) return
  record({ kind: 'layout', cards: [{ id, before: { file_id: c.file.id }, after: { file_id: '' } }] })
  patchLocal(id, { file: undefined })
  void sendGeometry([{ id, file_id: '' }])
  announce.value = 'Gambar dilepas dari bingkai.'
}
// Kartu gambar diseret ke bingkai kosong: bingkai memakai gambarnya dan kartu gambar dihapus (ke Tempat sampah),
// satu langkah undo. Bingkai yang sudah bergambar tidak diganti diam-diam; kartu gambar menjadi isi wadah biasa.
function frameAt(at: Pt, except: string): Card | null {
  const hit = shownCards.value
    .filter((c) => {
      if (c.id === except || c.kind !== 'shape' || c.file) return false
      const sc = c.content as ShapeContent
      if (!isFrame(sc.shape) || (sc.rotation || 0) !== 0) return false
      const b = frameBox(sc.shape, c.w, c.h, sc.stroke_width)
      return at.x >= c.x + b.x && at.x <= c.x + b.x + b.w && at.y >= c.y + b.y && at.y <= c.y + b.y + b.h
    })
    .sort((p, q) => (layers.value.get(q.id) ?? 0) - (layers.value.get(p.id) ?? 0))
  return hit[0] ?? null
}
async function fillFrameFromCard(frame: string, image: Card) {
  if (!image.file) return
  const file = image.file
  await asOneStepAsync(async () => {
    record({ kind: 'layout', cards: [{ id: frame, before: { file_id: '' }, after: { file_id: file.id } }] })
    patchLocal(frame, { file })
    await sendGeometry([{ id: frame, file_id: file.id }])
    const res = await deleteIds([image.id]).catch(() => undefined)
    if (res) {
      removeLocal([image.id])
      record({ kind: 'delete', ids: [image.id], batch: res.batch })
    }
  })
  select([frame])
  showToast('Gambar dimasukkan ke bingkai. Urungkan untuk mengembalikan kartu gambarnya.')
}

// Ganti berkas: posisi, ukuran, gaya, keterangan, grup, kunci, dan garis tetap. Undo memakai berkas lama lewat patch
// file_id (berkas lama tidak dihapus server; job harian membersihkannya setelah tidak dipakai kartu mana pun).
async function replaceCardFile(id: string, file: File) {
  const c = byId.value.get(id)
  if (!c || !canWrite.value) return
  const err = precheckFile(file)
  if (err) {
    showToast(err)
    return
  }
  const image = file.type.startsWith('image/')
  if (c.kind === 'shape' && !image) {
    showToast('Bingkai hanya bisa diisi gambar (JPEG, PNG, WebP, atau GIF).')
    return
  }
  if (c.kind === 'image' && !image) {
    showToast('Kartu gambar hanya bisa diganti dengan gambar (JPEG, PNG, WebP, atau GIF).')
    return
  }
  if (c.kind === 'file' && image) {
    showToast('Gambar ditaruh sebagai kartu gambar. Kartu berkas diganti dengan berkas yang bukan gambar.')
    return
  }
  uploadStatus.value = `Mengganti dengan ${file.name}`
  try {
    const res = await saving(() =>
      replaceFile(
        bid.value,
        id,
        file,
        (p) => (uploadStatus.value = `Mengganti dengan ${file.name} (${Math.round(p * 100)}%)`),
      ),
    )
    if (!res) return
    upsert([res.card])
    record({
      kind: 'layout',
      cards: [{ id, before: { file_id: res.old_file_id }, after: { file_id: res.card.file?.id } }],
    })
    announce.value = `Berkas kartu diganti dengan ${file.name}.`
  } catch (e) {
    if (e instanceof ApiError) showToast(e.message)
  } finally {
    uploadStatus.value = ''
  }
}

function openImage(mode: 'view' | 'crop' | 'frame') {
  if (only.value?.kind === 'image' && only.value.file) imageDialog.value = { mode, id: only.value.id }
}

// Potong bebas mengubah tinggi kartu mengikuti perbandingan potongan, supaya gambar tidak gepeng; posisi dan zoom
// memakai perbandingan bingkai yang ada.
function saveCrop(crop: Crop | null) {
  const c = imageCard.value
  const mode = imageDialog.value?.mode
  imageDialog.value = null
  if (!c || !canWrite.value) return
  const before = c.content as CaptionContent
  const after: CaptionContent = { caption: before.caption, ...(crop ? { crop } : {}) }
  record({ kind: 'content', id: c.id, before, after, version: c.content_version + 1 })
  onContent(c.id, after)
  if (mode === 'crop' && crop && c.file?.width && c.file.height && !c.locked) {
    const pad = before.caption ? 72 : 24
    const h = Math.round((c.w * crop.h * c.file.height) / (crop.w * c.file.width)) + pad
    applyLayout([{ id: c.id, after: { h: clamp(h, MIN_SIZE, MAX_SIZE) } }])
  }
  announce.value = crop ? 'Potongan gambar disimpan.' : 'Gambar ditampilkan utuh.'
}

function downloadOriginal() {
  const f = only.value?.file
  if (!f) return
  const a = document.createElement('a')
  a.href = downloadUrl(f.id)
  a.download = f.name
  a.click()
}

// Kartu anggota tim (revisi 51).
const teamOpen = ref(false)
let teamAt: { x: number; y: number } | undefined
function openTeam(at?: { x: number; y: number }) {
  if (!canWrite.value) return
  teamAt = at
  teamOpen.value = true
}

// Semua orang yang dipilih ditaruh berjajar rapi (grid otomatis) di tengah layar atau di titik "tambah di sini".
async function addPeople(list: PersonInfo[]) {
  teamOpen.value = false
  const dim = personSize(DEFAULT_PERSON)
  const pos = gridAt(list.length, dim, teamAt ?? centerWorld())
  const made: string[] = []
  for (const [i, p] of list.entries()) {
    const at = pos[i]!
    try {
      const res = await saving(() =>
        createCard(bid.value, {
          id: newId(),
          kind: 'person',
          x: clamp(at.x, -COORD_LIMIT, COORD_LIMIT),
          y: clamp(at.y, -COORD_LIMIT, COORD_LIMIT),
          w: dim.w,
          h: dim.h,
          color: '',
          content: { user_id: p.id, ...DEFAULT_PERSON },
        }),
      )
      if (res) {
        upsert([res.card])
        made.push(res.card.id)
      }
    } catch {
      break
    }
  }
  if (made.length) {
    record({ kind: 'create', ids: made })
    select(made)
    announce.value = `${made.length} kartu orang ditambahkan.`
  }
}

// Tampilan banyak kartu orang sekaligus: isi (dengan undo) dan ukuran kartu yang pas untuk tampilan itu. Kartu
// terkunci hanya berganti tampilan, ukurannya tetap.
function setPersonDisplay(patch: Partial<Omit<PersonContent, 'user_id'>>) {
  if (!canWrite.value) return
  const list = selCards.value.filter((c) => c.kind === 'person')
  const sizes: { id: string; after: Geo }[] = []
  for (const c of list) {
    const after = { ...(c.content as PersonContent), ...patch }
    record({ kind: 'content', id: c.id, before: c.content, after, version: c.content_version + 1 })
    onContent(c.id, after)
    if (!c.locked) sizes.push({ id: c.id, after: personSize(after) })
  }
  if (sizes.length) applyLayout(sizes)
  announce.value = `Tampilan ${list.length} kartu orang diganti.`
}

// Satu tabel aksi untuk menu dan pintasan keyboard. Setiap aksi memeriksa sendiri apakah berlaku.
const actions: Partial<Record<ShortcutId, () => void>> = {
  cut: cutSelection,
  copy: copySelection,
  paste: () => pasteHere(),
  duplicate: () => canWrite.value && duplicateSelection(),
  remove: () => void removeSelected(),
  copyStyle,
  pasteStyle: pasteStyleSel,
  stylePanel: () => selCards.value.length && (stylePanelOpen.value = true),
  group: groupSelected,
  ungroup: ungroupSelected,
  lock: toggleLock,
  front: () => reorder('front'),
  forward: () => reorder('forward'),
  backward: () => reorder('backward'),
  back: () => reorder('back'),
  alignLeft: () => canWrite.value && align('left'),
  alignHCenter: () => canWrite.value && align('hcenter'),
  alignRight: () => canWrite.value && align('right'),
  alignTop: () => canWrite.value && align('top'),
  alignVCenter: () => canWrite.value && align('vcenter'),
  alignBottom: () => canWrite.value && align('bottom'),
  spreadH: () => canWrite.value && align('hspread'),
  spreadV: () => canWrite.value && align('vspread'),
  sameWidth: () => matchSize('w'),
  sameHeight: () => matchSize('h'),
  sameSize: () => matchSize('wh'),
  tidy: tidySelected,
  rotate90,
  flipH: () => flip('x'),
  flipV: () => flip('y'),
  connect: () => canWrite.value && selected.value.size >= 2 && void connectInOrder(),
  newBoard: () => void boardFromSelection(),
  moveBoard: () => {
    if (!canWrite.value || !selected.value.size) return
    if (anyLocked.value) {
      showToast(`Pilihan berisi kartu terkunci. Buka kunci dulu (${keyLabel('lock')}), lalu pindahkan lagi.`)
      return
    }
    moveError.value = ''
    moveOpen.value = true
  },
  comments: () => only.value && (commentsFor.value = only.value.id),
  copyLink: copyCardLink,
  exportSel: () => selected.value.size && (exportOpen.value = true),
  zoomSel: zoomToSelection,
  sameKind: selectSameKind,
  replaceFile: pickReplace,
  crop: () => canWrite.value && openImage('crop'),
  frame: () => canWrite.value && openImage('frame'),
  viewFull: () => openImage('view'),
  download: downloadOriginal,
  addNote: () => void addCard('note', menuAt ?? undefined),
  addHeading: () => void addCard('heading', menuAt ?? undefined),
  addChecklist: () => void addCard('checklist', menuAt ?? undefined),
  addTable: () => void addCard('table', menuAt ?? undefined),
  addShape: () => void addCard('shape', menuAt ?? undefined, newShapeContent('rect'), { w: 160, h: 100 }),
  snap: toggleSnap,
  findInBoard: () => openFind(),
  followMe: () => (leading.value ? stopLead() : startLead()),
}
// Pintasan yang ditangani tabel ini; sisanya (Ctrl+C, Ctrl+D, Ctrl+Z, Ctrl+A, N, G, Delete) tetap di penangan lama.
const KEY_ACTIONS: ShortcutId[] = (Object.keys(actions) as ShortcutId[]).filter(
  (k) => !['copy', 'paste', 'duplicate', 'remove', 'addNote'].includes(k),
)

// Menu klik kanan: hanya aksi yang berlaku untuk pilihan saat itu. Kartu terkunci tidak menawarkan potong, hapus,
// rata, ukuran, dan putar; Admin (hanya baca) hanya aksi baca.
const menu = ref<{
  x: number
  y: number
  items: MenuItem[]
  label: string
  opener: HTMLElement | null
} | null>(null)
let menuAt: { x: number; y: number } | null = null
// Waktu menu dibuka oleh tekan lama, supaya event contextmenu browser yang menyusul tekan lama tidak membukanya lagi.
let pressOpenedAt = -Infinity

function mi(id: ShortcutId, text: string): MenuItem {
  return { id, label: text, key: keyLabel(id), run: actions[id] }
}

function selectionMenu(): MenuItem[] {
  const list = selCards.value
  const w = canWrite.value
  const locked = anyLocked.value
  const n = list.length
  const one = only.value
  const out: MenuItem[] = []
  if (w && !locked) out.push(mi('cut', 'Potong'))
  out.push(mi('copy', 'Salin'))
  if (w) out.push(mi('paste', 'Tempel'), mi('duplicate', 'Duplikat'))
  if (w && !locked) out.push({ ...mi('remove', 'Hapus'), danger: true })
  if (w) {
    out.push(mi('copyStyle', 'Salin gaya'))
    if (copiedStyle.value) out.push(mi('pasteStyle', 'Tempel gaya'))
    out.push(mi('stylePanel', 'Panel gaya'))
    if (units([...selected.value], cards.value, groupScope.value).length >= 2)
      out.push(mi('group', 'Jadikan grup'))
    if (hasGroup([...selected.value], cards.value, groupScope.value)) out.push(mi('ungroup', 'Pisahkan grup'))
    out.push(mi('lock', list.every((c) => c.locked) ? 'Buka kunci posisi' : 'Kunci posisi'))
    out.push({
      id: 'urutan',
      label: 'Urutan',
      children: [
        mi('front', 'Paling depan'),
        mi('forward', 'Maju'),
        mi('backward', 'Mundur'),
        mi('back', 'Paling belakang'),
      ],
    })
  }
  const unitCount = units([...selected.value], cards.value, groupScope.value).length
  if (w && !locked && unitCount >= 2) {
    out.push({
      id: 'rata',
      label: 'Rata',
      children: [
        mi('alignLeft', 'Rata kiri'),
        mi('alignHCenter', 'Rata tengah mendatar'),
        mi('alignRight', 'Rata kanan'),
        mi('alignTop', 'Rata atas'),
        mi('alignVCenter', 'Rata tengah tegak'),
        mi('alignBottom', 'Rata bawah'),
        ...(unitCount >= 3 ? [mi('spreadH', 'Sebar mendatar'), mi('spreadV', 'Sebar tegak')] : []),
      ],
    })
  }
  if (w && !locked && n >= 2) {
    out.push({
      id: 'ukuran',
      label: 'Ukuran',
      children: [
        mi('sameWidth', 'Samakan lebar'),
        mi('sameHeight', 'Samakan tinggi'),
        mi('sameSize', 'Samakan keduanya'),
      ],
    })
    out.push(mi('tidy', 'Rapikan jadi grid'))
  }
  if (w && list.some((c) => c.kind === 'shape')) {
    if (!list.some((c) => c.kind === 'shape' && c.locked)) out.push(mi('rotate90', 'Putar 90 derajat'))
    out.push(mi('flipH', 'Balik mendatar'), mi('flipV', 'Balik tegak'))
  }
  const persons = list.filter((c) => c.kind === 'person')
  if (w && persons.length) {
    const cur = (k: keyof PersonContent, v: string) =>
      persons.every((c) => (c.content as PersonContent)[k] === v)
    out.push({
      id: 'tampilanOrang',
      label: 'Tampilan kartu orang',
      children: [
        ...PERSON_VIEWS.map((o) => ({
          id: `v-${o.value}`,
          label: o.label,
          checked: cur('view', o.value),
          run: () => setPersonDisplay({ view: o.value }),
        })),
        ...PERSON_SIZES.map((o) => ({
          id: `s-${o.value}`,
          label: `Ukuran ${o.label.toLowerCase()}`,
          checked: cur('size', o.value),
          run: () => setPersonDisplay({ size: o.value }),
        })),
        ...PERSON_LAYOUTS.map((o) => ({
          id: `l-${o.value}`,
          label: o.label,
          checked: cur('layout', o.value),
          run: () => setPersonDisplay({ layout: o.value }),
        })),
      ],
    })
  }
  if (w && n >= 2) out.push(mi('connect', 'Hubungkan dengan garis (urutan pilih)'))
  if (w && !locked) out.push(mi('newBoard', 'Jadikan papan baru'), mi('moveBoard', 'Pindahkan ke papan lain'))
  if (one) out.push(mi('comments', 'Komentar'), mi('copyLink', 'Salin tautan kartu'))
  // Dulu di pilihan "Aksi lain" bar pilihan (W3 dan W5); sejak revisi 52 bar pilihan memakai menu ini.
  if (one && connectorsOf(one.id).length)
    out.push({
      id: 'lines',
      label: `Garis (${connectorsOf(one.id).length})`,
      run: () => (connectorIds.value = connectorsOf(one.id).map((c) => c.id)),
    })
  if (one?.kind === 'shape' && w)
    out.push({ id: 'shapestyle', label: 'Gaya bentuk', run: () => (shapeStyleId.value = one.id) })
  // Revisi 57d5: tautan konektor halaman lain.
  if (one?.kind === 'shape' && (one.content as ShapeContent).shape === 'fc_offpage') {
    const link = offpageLink(one)
    if (link) out.push({ id: 'followLink', label: 'Buka tujuan', run: () => void followLink(one) })
    if (w)
      out.push({
        id: 'setLink',
        label: link ? 'Ganti tujuan tautan' : 'Tautkan ke kartu atau papan',
        run: () => (linkFor.value = one.id),
      })
    if (w && link) out.push({ id: 'unlink', label: 'Lepas tautan', run: () => unlink(one) })
  }
  // Revisi 56: aksi lane yang diklik kanan (ganti nama, urutan, hapus).
  if (one && w && menuLane?.id === one.id) {
    const sc = one.content as ShapeContent
    const i = menuLane.index
    const n = sc.lanes?.length ?? 0
    const word = sc.shape === 'uml_fragment' ? 'operand' : 'lane'
    const rows = laneOrient(sc.shape) === 'rows'
    const children: MenuItem[] = [
      {
        id: 'laneRename',
        label: `Ganti nama ${word}`,
        run: () => (laneEdit.value = { id: one.id, index: i, nonce: Date.now() }),
      },
    ]
    if (i > 0)
      children.push({
        id: 'laneUp',
        label: rows ? `Naikkan ${word}` : `Geser ${word} ke kiri`,
        run: () => moveLane(one.id, i, -1),
      })
    if (i < n - 1)
      children.push({
        id: 'laneDown',
        label: rows ? `Turunkan ${word}` : `Geser ${word} ke kanan`,
        run: () => moveLane(one.id, i, 1),
      })
    if (n > 1)
      children.push({
        id: 'laneRemove',
        label: `Hapus ${word}`,
        danger: true,
        run: () => deleteLane(one.id, i),
      })
    out.push({
      id: 'lane',
      label: `${word === 'lane' ? 'Lane' : 'Operand'} ${i + 1}${sc.lanes?.[i]?.label ? `: ${sc.lanes[i]!.label}` : ''}`,
      children,
    })
  }
  if (one?.kind === 'shape' && w && laneOrient((one.content as ShapeContent).shape))
    out.push({
      id: 'addLane',
      label: (one.content as ShapeContent).shape === 'uml_fragment' ? 'Tambah operand' : 'Tambah lane',
      run: () => addLaneTo(one.id),
    })
  if (one?.kind === 'shape' && w && isLifeline((one.content as ShapeContent).shape))
    out.push({
      id: 'selfMessage',
      label: 'Tambah pesan ke diri sendiri',
      run: () => void addSelfMessage(one.id),
    })
  if (one && quickSource.value?.id === one.id)
    out.push({
      id: 'quickAdd',
      label: 'Tambah bentuk tersambung',
      key: keyLabel('quickAdd'),
      run: () => void addConnected(quickDir(one.id)),
    })
  if (isMindCard(one) && one && w) {
    if (mindKidsOf(one.id))
      out.push({
        id: 'mindFold',
        label: (one.content as ShapeContent).folded ? 'Buka cabang' : 'Lipat cabang',
        run: () => toggleFold(one.id),
      })
    out.push(
      { id: 'mindChild', label: 'Tambah cabang anak', key: 'Tab', run: () => void addMind(one, 'child') },
      { id: 'mindTidy', label: 'Rapikan mind map', run: () => asOneStep(() => relayoutMind(one.id)) },
    )
  }
  if (one?.kind === 'shape' && isFrame((one.content as ShapeContent).shape) && w) {
    if (!one.file) out.push(mi('replaceFile', 'Isi gambar...'))
    else {
      const fit = frameImage(one.content as ShapeContent).fit
      out.push(
        mi('replaceFile', 'Ganti gambar...'),
        {
          id: 'frameFit',
          label: fit === 'cover' ? 'Muat gambar utuh' : 'Isi penuh bingkai',
          run: () => setFrameFit(one.id, fit === 'cover' ? 'contain' : 'cover'),
        },
        { id: 'framePan', label: 'Geser posisi gambar', run: () => (imagePan.value = one.id) },
        { id: 'frameDetach', label: 'Lepas gambar', run: () => detachFrameImage(one.id) },
      )
    }
  }
  if (one?.kind === 'image' && one.file) {
    if (w)
      out.push(
        mi('replaceFile', 'Ganti gambar'),
        mi('crop', 'Potong gambar'),
        mi('frame', 'Atur posisi dan zoom'),
      )
    out.push(mi('viewFull', 'Lihat ukuran penuh'), mi('download', 'Unduh berkas asli'))
  } else if (one?.kind === 'file' && one.file) {
    if (w) out.push(mi('replaceFile', 'Ganti berkas'))
    out.push(mi('download', 'Unduh berkas'))
  }
  out.push(mi('exportSel', 'Ekspor pilihan (PNG atau PDF)'), mi('zoomSel', 'Zoom ke pilihan'))
  out.push(mi('sameKind', 'Pilih semua yang sejenis'))
  return out
}

function emptyMenu(): MenuItem[] {
  const out: MenuItem[] = []
  if (canWrite.value) {
    out.push({
      id: 'pasteHere',
      label: 'Tempel di sini',
      key: keyLabel('paste'),
      run: () => pasteHere(menuAt ?? undefined),
    })
    out.push({
      id: 'tambah',
      label: 'Tambah kartu di sini',
      children: [
        mi('addNote', 'Catatan'),
        mi('addHeading', 'Judul'),
        mi('addChecklist', 'Checklist'),
        mi('addTable', 'Tabel'),
        mi('addShape', 'Bentuk'),
        { id: 'addTeam', label: 'Anggota tim', run: () => openTeam(menuAt ?? undefined) },
      ],
    })
  }
  out.push(
    {
      id: 'selectAll',
      label: 'Pilih semua',
      key: keyLabel('selectAll'),
      run: () => {
        select(cards.value.map((c) => c.id))
        announce.value = `${cards.value.length} kartu terpilih.`
      },
    },
    { id: 'fit', label: 'Pas ke layar', key: keyLabel('fit'), run: fit },
    { id: 'grid', label: 'Grid', key: keyLabel('grid'), checked: gridOn.value, run: toggleGrid },
    { id: 'snap', label: 'Snap ke grid', key: keyLabel('snap'), checked: snapOn.value, run: toggleSnap },
  )
  if (canWrite.value && canUndo.value)
    out.push({ id: 'undo', label: 'Urungkan', key: keyLabel('undo'), run: () => void runStep('undo') })
  if (canWrite.value && canRedo.value)
    out.push({ id: 'redo', label: 'Ulangi', key: keyLabel('redo'), run: () => void runStep('redo') })
  return out
}

function openMenu(x: number, y: number, opener: HTMLElement | null, onCard: boolean) {
  menu.value =
    onCard && !selected.value.size && selectedConnector.value
      ? { x, y, opener, items: lineMenu(), label: 'Aksi untuk garis terpilih' }
      : onCard
        ? { x, y, opener, items: selectionMenu(), label: `Aksi untuk ${selected.value.size} kartu terpilih` }
        : { x, y, opener, items: emptyMenu(), label: 'Aksi kanvas' }
}

function closeMenu(refocus: boolean) {
  const opener = menu.value?.opener
  menu.value = null
  if (refocus) (opener ?? canvas.value)?.focus({ preventScroll: true })
}

function worldAt(clientX: number, clientY: number) {
  const r = canvas.value!.getBoundingClientRect()
  return toWorld(view.value, clientX - r.left, clientY - r.top)
}

// Klik kanan menggantikan menu browser hanya di kanvas dan kartu yang tidak sedang diedit. Di editor teks, isian,
// dan kartu yang sedang diedit, menu bawaan browser tetap muncul (salin, tempel, ejaan).
function onContextMenu(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (t.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return
  const id = t.closest<HTMLElement>('[data-card]')?.dataset.card
  if (id && id === editingId.value) return
  e.preventDefault()
  // Tekan lama di layar sentuh sudah membuka menu sendiri; event contextmenu browser yang menyusul diabaikan.
  if (performance.now() - pressOpenedAt < 800) return
  if (penOn.value) return
  const line = t.closest<HTMLElement>('[data-connector]')?.dataset.connector
  if (!id && line) {
    select([])
    selectedConnector.value = line
    openMenu(e.clientX, e.clientY, canvas.value, true)
    return
  }
  if (id && byId.value.has(id)) {
    if (!selected.value.has(id)) select(unitIds(id))
    focusedId.value = id
    menuLane = laneAtPoint(id, worldAt(e.clientX, e.clientY))
    openMenu(e.clientX, e.clientY, t.closest<HTMLElement>('[data-card]'), true)
  } else {
    menuAt = worldAt(e.clientX, e.clientY)
    openMenu(e.clientX, e.clientY, canvas.value, false)
  }
}

function openMenuFromKeyboard() {
  menuLane = null
  if (!selected.value.size && selectedConnector.value) {
    const r = canvas.value!.getBoundingClientRect()
    openMenu(r.left + r.width / 2, r.top + r.height / 2, canvas.value, true)
    return
  }
  const id = focusedId.value && selected.value.has(focusedId.value) ? focusedId.value : null
  const el = id ? canvas.value?.querySelector<HTMLElement>(`[data-card="${id}"]`) : null
  if (id && el) {
    const r = el.getBoundingClientRect()
    openMenu(r.left + Math.min(r.width / 2, 40), r.top + Math.min(r.height / 2, 40), el, true)
    return
  }
  const r = canvas.value!.getBoundingClientRect()
  menuAt = worldAt(r.left + r.width / 2, r.top + r.height / 2)
  openMenu(r.left + r.width / 2, r.top + r.height / 2, canvas.value, false)
}

// Tekan lama 500 ms di layar sentuh membuka menu; geser lebih dari 8 px membatalkannya.
let pressTimer: ReturnType<typeof setTimeout> | undefined
let pressStart: { x: number; y: number } | null = null
function startPress(e: PointerEvent, id: string | null) {
  clearTimeout(pressTimer)
  const x = e.clientX
  const y = e.clientY
  pressStart = { x, y }
  pressTimer = setTimeout(() => {
    pressStart = null
    pressOpenedAt = performance.now()
    gesture = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    dragOffset.value = { dx: 0, dy: 0 }
    if (id && byId.value.has(id)) {
      if (!selected.value.has(id)) select(unitIds(id))
      openMenu(x, y, canvas.value?.querySelector<HTMLElement>(`[data-card="${id}"]`) ?? null, true)
    } else {
      menuAt = worldAt(x, y)
      openMenu(x, y, canvas.value, false)
    }
  }, 500)
}
function cancelPress() {
  clearTimeout(pressTimer)
  pressStart = null
}
onBeforeUnmount(() => clearTimeout(pressTimer))

// ---------------------------------------------------------------------------------------------------------------
// Undo dan redo (hanya aksi sendiri)

// Undo dan redo garis menghormati kunci (revisi 55): garis yang menempel di kartu terkunci atau kartu yang sedang
// diedit orang lain tidak diubah. Pesannya sama dengan aksi kartu terkunci dan undo yang dilewati; langkahnya tetap
// di tumpukan semula, jadi bisa diulang sesudah kunci dibuka.
function lineAllowed(ends: (string | null)[]): boolean {
  const block = lineBlocked(ends, byId.value, (id) => {
    const l = remoteLocks.value[id]
    return !!l && l.id !== myId.value
  })
  if (block === 'locked') lockedToast(ends.filter((id) => id && byId.value.get(id)?.locked).length)
  else if (block === 'busy') showToast('Sebagian langkah tidak dibatalkan karena sudah diubah orang lain.')
  return !block
}
function keep(stack: Step[], step: Step) {
  stack.push(step)
  historyVersion.value++
}

// Menjalankan satu langkah ke arah dir. Mengembalikan jumlah field yang dilewati, atau keep bila langkah ditolak
// (kunci) dan harus tetap di tumpukan semula.
async function applyStep(step: Step, dir: 'undo' | 'redo'): Promise<number | 'keep'> {
  let skipped = 0
  switch (step.kind) {
    case 'layout': {
      const r = layoutPatches(step, byId.value, dir)
      skipped = r.skipped
      // Gambar yang sudah dibersihkan job harian (dilepas lebih dari sehari yang lalu): server menolak dengan 400.
      // Langkahnya dilewati dengan pesan, bukan gagal diam-diam (revisi 57b).
      if (r.patches.some((p) => 'file_id' in p && p.file_id)) {
        try {
          const res = await saving(() => patchCards(bid.value, r.patches))
          if (res) upsert(res.cards)
        } catch (e) {
          if (e instanceof ApiError && e.status === 400) {
            saveError.value = ''
            showToast('Gambar sudah tidak tersedia (berkasnya sudah dibersihkan). Langkah ini dilewati.')
          }
        }
        break
      }
      for (const p of r.patches) {
        const { id, ...rest } = p
        patchLocal(id, {
          ...rest,
          color: rest.color === undefined ? byId.value.get(id)?.color : rest.color || null,
        } as Partial<Card>)
      }
      await sendGeometry(r.patches)
      break
    }
    case 'create':
      if (dir === 'undo') {
        const ids = step.ids.filter((id) => byId.value.has(id))
        if (ids.length) {
          const res = await deleteIds(ids)
          if (res) {
            removeLocal(ids)
            step.batch = res.batch
          }
        }
      } else if (step.batch) {
        await saving(() => restoreBatch(step.batch!))
        await load(true)
      }
      break
    case 'delete':
      if (dir === 'undo') {
        await saving(() => restoreBatch(step.batch))
        await load(true)
      } else {
        const ids = step.ids.filter((id) => byId.value.has(id))
        const res = ids.length ? await deleteIds(ids) : undefined
        if (res) {
          removeLocal(ids)
          step.batch = res.batch
        }
      }
      break
    case 'content': {
      const cur = byId.value.get(step.id)
      if (!cur || cur.content_version !== step.version) {
        skipped = 1
        break
      }
      const res = await saving(() =>
        patchCards(bid.value, [
          {
            id: step.id,
            content: (dir === 'undo' ? step.before : step.after) as Card['content'],
            base_content_version: cur.content_version,
          },
        ]),
      )
      if (res) {
        upsert(res.cards)
        const base = step.base ?? step.version - 1
        step.base = cur.content_version
        step.version = res.cards[0]!.content_version
        chainContentVersion(dir === 'undo' ? history.undo : history.redo, step.id, base, step.version)
      }
      break
    }
    case 'checklist':
      await onChecklist(step.id, (dir === 'undo' ? step.ops.undo : step.ops.redo) as ChecklistOp, false)
      break
    case 'lineZ': {
      const c = connectors.value.find((x) => x.id === step.id)
      if (!lineAllowed(c ? [c.from, c.to] : [])) return 'keep'
      await setLineZ(step.id, dir === 'undo' ? step.before : step.after, false)
      break
    }
    case 'line': {
      const c = connectors.value.find((x) => x.id === step.id)
      if (!lineAllowed(c ? [c.from, c.to] : [])) return 'keep'
      const r = linePatch(step, c, dir)
      skipped = r.skipped
      if (r.patch) {
        const res = await saving(() => updateConnector(bid.value, step.id, r.patch as ConnectorUpdate))
        if (res) upsertConnectors([res.connector])
      }
      break
    }
    case 'linesGone':
      if (!lineAllowed(step.ends)) return 'keep'
      if (dir === 'undo') {
        for (const b of step.batches) await saving(() => restoreBatch(b))
        await load(true)
      } else {
        step.batches = []
        for (const id of step.ids.filter((x) => connectors.value.some((c) => c.id === x))) {
          const res = await saving(() => deleteConnector(bid.value, id))
          if (res) step.batches.push(res.batch)
        }
        removeConnectors(step.ids)
      }
      break
    case 'connectors':
      if (
        !lineAllowed(
          step.ids.flatMap((id) => {
            const c = connectors.value.find((x) => x.id === id)
            return c ? [c.from, c.to] : []
          }),
        )
      )
        return 'keep'
      if (dir === 'undo') {
        step.batches = []
        for (const id of step.ids) {
          const res = await saving(() => deleteConnector(bid.value, id))
          if (res) step.batches.push(res.batch)
        }
        removeConnectors(step.ids)
      } else {
        for (const b of step.batches) await saving(() => restoreBatch(b))
        await load(true)
      }
      break
    case 'batch': {
      const list = dir === 'undo' ? [...step.steps].reverse() : step.steps
      for (const sub of list) {
        const r = await applyStep(sub, dir)
        if (r === 'keep') return 'keep'
        skipped += r
      }
      break
    }
  }
  return skipped
}

async function runStep(dir: 'undo' | 'redo') {
  const from = dir === 'undo' ? history.undo : history.redo
  const to = dir === 'undo' ? history.redo : history.undo
  const step = from.pop()
  historyVersion.value++
  if (!step) return
  let skipped = 0
  try {
    const r = await applyStep(step, dir)
    if (r === 'keep') return keep(from, step)
    skipped = r
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
  to.push(step)
  historyVersion.value++
  if (skipped > 0) showToast('Sebagian langkah tidak dibatalkan karena sudah diubah orang lain.')
  else announce.value = dir === 'undo' ? 'Langkah dibatalkan.' : 'Langkah diulang.'
}

// ---------------------------------------------------------------------------------------------------------------
// Salin, tempel, duplikat

const CLIP_PREFIX = 'nvm-whiteboard:'
type ClipCard = {
  kind: CardKind
  x: number
  y: number
  w: number
  h: number
  color: CardColor | null
  content: Card['content']
  title?: string
  file_id?: string
  style?: CardStyle
  locked?: boolean
  group_ids?: string[]
  // Id asal (revisi 57d4): rujukan event batas dan tautan ke kartu yang ikut disalin dipetakan ke salinannya.
  id?: string
}
let clipMemory = ''

function clipOf(ids: string[]): string {
  const list: ClipCard[] = ids
    .map((id) => byId.value.get(id))
    .filter((c): c is Card => !!c)
    .slice(0, 100)
    .map((c) => ({
      kind: c.kind,
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      color: c.color,
      content: c.content,
      title: c.ref?.title,
      file_id: c.file?.id,
      style: c.style,
      locked: c.locked,
      group_ids: c.group_ids,
      id: c.id,
    }))
  return CLIP_PREFIX + JSON.stringify({ v: 1, board: bid.value, cards: list })
}

function copySelection() {
  if (selected.value.size === 0) return
  clipMemory = clipOf([...selected.value])
  navigator.clipboard?.writeText(clipMemory).catch(() => undefined)
  announce.value = `${selected.value.size} kartu disalin.`
}

async function pasteText(text: string, sameOffset = false, at?: { x: number; y: number }) {
  if (!canWrite.value || !text.startsWith(CLIP_PREFIX)) return false
  let data: { board?: string; cards?: ClipCard[] }
  try {
    data = JSON.parse(text.slice(CLIP_PREFIX.length))
  } catch {
    return false
  }
  const list = (data.cards ?? []).slice(0, 100)
  const b = bounds(list)
  if (!b) return false
  // Di papan yang sama kartu digeser 24 px; di papan lain kelompoknya ditaruh di tengah layar.
  const c = centerWorld()
  // "Tempel di sini" (menu klik kanan): pojok kiri atas kelompok di titik klik.
  const dx = at
    ? Math.round(at.x - b.x)
    : data.board === bid.value || sameOffset
      ? 24
      : Math.round(c.x - (b.x + b.w / 2))
  const dy = at
    ? Math.round(at.y - b.y)
    : data.board === bid.value || sameOffset
      ? 24
      : Math.round(c.y - (b.y + b.h / 2))
  // Salinan mendapat id grup baru, supaya tidak bergabung ke grup aslinya; gaya dan kunci ikut.
  const paths = remap(
    list.map((k) => k.group_ids ?? []),
    newId,
  )
  const made: string[] = []
  const ids = new Map(list.map((k, i) => [k.id ?? `#${i}`, newId()]))
  const sameBoard = data.board === bid.value
  for (const [i, k] of list.entries()) {
    const input: NewCard = {
      id: ids.get(k.id ?? `#${i}`)!,
      kind: k.kind,
      x: clamp(k.x + dx, -COORD_LIMIT, COORD_LIMIT),
      y: clamp(k.y + dy, -COORD_LIMIT, COORD_LIMIT),
      w: k.w,
      h: k.h,
      color: k.color ?? '',
    }
    // Kartu papan ditempel sebagai papan baru yang kosong; isinya tidak ikut tersalin.
    if (k.kind === 'board') input.title = `${k.title ?? 'Papan'} (salinan)`.slice(0, 120)
    else
      input.content = k.kind === 'shape' ? pastedRefs(k.content as ShapeContent, ids, sameBoard) : k.content
    if (k.file_id) input.file_id = k.file_id
    if (k.style) input.style = k.style
    if (k.locked) input.locked = true
    if (paths[i]?.length) input.group_ids = paths[i]
    try {
      const res = await saving(() => createCard(bid.value, input))
      if (res) {
        upsert([res.card])
        made.push(res.card.id)
      }
    } catch {
      break
    }
  }
  if (made.length) {
    record({ kind: 'create', ids: made })
    select(made)
    announce.value = `${made.length} kartu ditempel.`
  }
  return true
}

// Rujukan kartu di isi bentuk yang ditempel (revisi 57d4 dan 57d5). Event batas menempel ke salinan task-nya, atau
// dilepas bila task-nya tidak ikut disalin (supaya salinan tidak ikut task aslinya). Tautan ke kartu yang ikut disalin
// menaut ke salinannya; tautan ke kartu lain tetap bila ditempel di papan yang sama, dan dilepas di papan lain
// (konektor hanya menaut ke kartu di papannya sendiri). Tautan ke papan tetap.
function pastedRefs(c: ShapeContent, ids: Map<string, string>, sameBoard: boolean): ShapeContent {
  if (!c.attach && c.link?.kind !== 'card') return c
  const out = { ...c }
  if (c.attach) {
    const to = ids.get(c.attach.card)
    if (to) out.attach = { ...c.attach, card: to }
    else delete out.attach
  }
  if (c.link?.kind === 'card') {
    const to = ids.get(c.link.id)
    if (to) out.link = { kind: 'card', id: to }
    else if (!sameBoard) delete out.link
  }
  return out
}

function duplicateSelection() {
  if (selected.value.size === 0) return
  pasteText(clipOf([...selected.value]), true)
}

function onPaste(e: ClipboardEvent) {
  const el = document.activeElement
  if (editingId.value || !canvas.value || !(el === canvas.value || canvas.value.contains(el))) return
  // Tangkapan layar dan berkas dari clipboard menjadi kartu gambar atau berkas di tengah layar.
  const files = pastedFiles(e.clipboardData, new Date())
  // Satu kartu gambar atau berkas terpilih: tempelan mengganti berkasnya (revisi 50), bukan kartu baru.
  const only = selected.value.size === 1 ? byId.value.get([...selected.value][0]!) : undefined
  // Bingkai terpilih (revisi 57b): tempelan gambar mengisi bingkainya.
  const frame = only?.kind === 'shape' && isFrame((only.content as ShapeContent).shape)
  if (files.length === 1 && canWrite.value && (only?.kind === 'image' || only?.kind === 'file' || frame)) {
    e.preventDefault()
    replaceCardFile(only.id, files[0]!)
    return
  }
  if (files.length && canWrite.value) {
    e.preventDefault()
    uploadFiles(files)
    return
  }
  const text = e.clipboardData?.getData('text/plain') || clipMemory
  if (text.startsWith(CLIP_PREFIX)) {
    e.preventDefault()
    pasteText(text)
  }
}
onMounted(() => document.addEventListener('paste', onPaste))

// ---------------------------------------------------------------------------------------------------------------
// Alat: klik menaruh kartu di tengah layar, seret menaruhnya di titik lepas.

type ToolKind = CardKind | 'upload' | 'template' | 'team'
const tools: { kind: ToolKind; label: string; path: string }[] = [
  { kind: 'note', label: 'Catatan', path: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h5' },
  { kind: 'heading', label: 'Judul', path: 'M6 5v14M18 5v14M6 12h12' },
  { kind: 'checklist', label: 'Checklist', path: 'M4 7l2 2 3-3M4 15l2 2 3-3M12 8h8M12 16h8' },
  { kind: 'board', label: 'Papan', path: 'M4 4h16v16H4zM8 8h3v3H8zM13 8h3M13 11h3M8 14h8' },
  { kind: 'upload', label: 'Berkas', path: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4' },
  {
    kind: 'link',
    label: 'Tautan',
    path: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  },
  { kind: 'column', label: 'Kolom', path: 'M5 4h6v16H5zM13 4h6v10h-6z' },
  { kind: 'drawing', label: 'Gambar', path: 'M4 20l4-1 11-11-3-3L5 16zM14 7l3 3' },
  { kind: 'table', label: 'Tabel', path: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14' },
  { kind: 'template', label: 'Template', path: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7' },
  {
    kind: 'team',
    label: 'Tim',
    path: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3 3 0 0 1 0 6M18 14c2 .8 3 2.8 3 6',
  },
  {
    kind: 'shape',
    label: 'Bentuk',
    path: 'M3 14h7v7H3zM17.5 3a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7M14 21l3.5-7 3.5 7z',
  },
]

// Alat yang membuka pilihan dulu (berkas, tautan) mengingat titik lepasnya.
let toolAt: { x: number; y: number } | undefined
function useTool(kind: ToolKind, at?: { x: number; y: number }) {
  toolAt = at
  listMode.value = false
  if (kind === 'drawing') {
    if (penOn.value) stopPen()
    else startPen()
    return
  }
  stopPen()
  if (kind === 'upload') fileInput.value?.click()
  else if (kind === 'template') {
    templateError.value = ''
    templateOpen.value = true
  } else if (kind === 'shape') shapePaletteOpen.value = true
  else if (kind === 'team') openTeam(at)
  else if (kind === 'link') {
    linkError.value = ''
    linkOpen.value = true
  } else addCard(kind, at)
}
const toolDrag = ref<{
  kind: ToolKind
  x: number
  y: number
  moved: boolean
  startX: number
  startY: number
} | null>(null)
let suppressClick = false

function onToolDown(kind: ToolKind, e: PointerEvent) {
  if (!canWrite.value || (e.pointerType === 'mouse' && e.button !== 0)) return
  toolDrag.value = { kind, x: e.clientX, y: e.clientY, moved: false, startX: e.clientX, startY: e.clientY }
  window.addEventListener('pointermove', onToolMove)
  window.addEventListener('pointerup', onToolUp)
  window.addEventListener('pointercancel', onToolCancel)
}
function onToolMove(e: PointerEvent) {
  const d = toolDrag.value
  if (!d) return
  d.x = e.clientX
  d.y = e.clientY
  if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) d.moved = true
  toolDrag.value = { ...d }
}
function endToolDrag() {
  window.removeEventListener('pointermove', onToolMove)
  window.removeEventListener('pointerup', onToolUp)
  window.removeEventListener('pointercancel', onToolCancel)
}
function onToolCancel() {
  endToolDrag()
  toolDrag.value = null
}
function onToolUp(e: PointerEvent) {
  endToolDrag()
  const d = toolDrag.value
  toolDrag.value = null
  if (!d?.moved || !canvas.value) return
  suppressClick = true
  const r = canvas.value.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
  useTool(d.kind, toWorld(view.value, e.clientX - r.left, e.clientY - r.top))
}
function onToolClick(kind: ToolKind) {
  if (suppressClick) {
    suppressClick = false
    return
  }
  sheetOpen.value = false
  useTool(kind)
}
const toolGhost = computed(() => {
  const d = toolDrag.value
  if (!d?.moved) return null
  return {
    label: tools.find((t) => t.kind === d.kind)?.label ?? '',
    style: { left: `${d.x + 8}px`, top: `${d.y + 8}px` },
  }
})

// ---------------------------------------------------------------------------------------------------------------
// Mode pena (revisi A): coret langsung di kanvas, di atas kartu. Satu sesi pena orang yang sama menjadi satu objek
// gambar; lewat batas (300 goresan, 6.000 titik, atau 4.000 px) sesi otomatis memulai objek baru. Goresan yang
// sedang digambar disiarkan langsung lewat WebSocket, dan disimpan lewat REST saat goresan selesai.

const penOn = ref(false)
const penColor = ref('tinta')
const penWidth = ref(4)
const penEraser = ref(false)
// Objek gambar sesi ini (dikunci selama sesi, supaya penghapus orang lain ditolak dengan nama kita).
const penObject = ref<string | null>(null)
const live = shallowRef<PenStroke | null>(null)
// Goresan yang sudah selesai tetapi belum dijawab server, tetap tampil supaya tidak berkedip.
const pendingInk = shallowRef<PenStroke[]>([])
const remoteInk = ref<Record<number, PenStroke & { at: number; color: string }>>({})
let penChain: Promise<unknown> = Promise.resolve()
let lastInkSent = 0

function startPen() {
  if (!canWrite.value) return
  if (editingId.value) stopEdit()
  select([])
  penOn.value = true
  penEraser.value = false
  announce.value =
    'Mode pena aktif. Coret di kanvas; dua jari untuk menggeser. Escape atau Selesai untuk keluar.'
}

// Escape keluar dari mode pena di mana pun fokusnya (kanvas, toolbar pena, atau halaman), kecuali di dialog.
function onPenEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !penOn.value || (e.target as HTMLElement | null)?.closest?.('dialog')) return
  e.preventDefault()
  stopPen()
}
watch(penOn, (on) => {
  if (on) window.addEventListener('keydown', onPenEscape)
  else window.removeEventListener('keydown', onPenEscape)
})

function stopPen() {
  if (!penOn.value) return
  penOn.value = false
  live.value = null
  if (penObject.value) send({ t: 'unlock', card: penObject.value })
  penObject.value = null
  announce.value = 'Mode pena selesai.'
}

function penPoint(e: PointerEvent): [number, number] {
  const p = local(e)
  const w = toWorld(view.value, p.x, p.y)
  return [Math.round(w.x), Math.round(w.y)]
}

function drawingObjects() {
  return shownCards.value.filter((c) => c.kind === 'drawing') as (Card & { content: DrawingContent })[]
}

async function eraseAt(e: PointerEvent) {
  const [x, y] = penPoint(e)
  const hit = hitStroke(drawingObjects(), x, y, 8 / view.value.zoom)
  if (!hit) return
  const lock = remoteLocks.value[hit.id]
  if (lock && lock.id !== myId.value) {
    showToast(`${lock.name} sedang menggambar di objek ini. Tunggu sampai selesai, lalu hapus.`)
    return
  }
  const obj = byId.value.get(hit.id)
  if (!obj) return
  if ((obj.content as DrawingContent).strokes.length <= 1) {
    if (penObject.value === hit.id) penObject.value = null
    const res = await deleteIds([hit.id]).catch(() => undefined)
    if (res) {
      removeLocal([hit.id])
      record({ kind: 'delete', ids: [hit.id], batch: res.batch })
      showToast('Gambar dipindah ke Tempat sampah.', res.batch)
    }
    return
  }
  try {
    const res = await saving(() => drawingOp(bid.value, hit.id, { op: 'remove', index: hit.index }))
    if (res) upsert([res.card])
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) showToast(err.message)
  }
}

function onPenDown(e: PointerEvent) {
  if (!penOn.value || (e.pointerType === 'mouse' && e.button !== 0)) return
  e.preventDefault()
  markActive()
  // Dua jari: goresan dibatalkan, kanvas digeser dan di-zoom seperti biasa.
  if (trackTouch(e)) {
    live.value = null
    send({ t: 'ink_end' })
    begin(e)
    return
  }
  if (penEraser.value) {
    eraseAt(e)
    return
  }
  try {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  } catch {
    // Pointer sintetis tidak bisa di-capture; gerakan tetap terbaca selama di atas kanvas.
  }
  live.value = { color: penColor.value, width: penWidth.value, points: penPoint(e) }
}

function onPenMove(e: PointerEvent) {
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) touches.set(e.pointerId, local(e))
  if (gesture?.kind === 'pinch') return
  if (penEraser.value && e.buttons === 1) {
    eraseAt(e)
    return
  }
  const s = live.value
  if (!s) return
  const [x, y] = penPoint(e)
  const n = s.points.length
  if (n >= MAX_STROKE_POINTS * 8 || (s.points[n - 2] === x && s.points[n - 1] === y)) return
  live.value = { ...s, points: [...s.points, x, y] }
  const now = performance.now()
  if (now - lastInkSent > 66) {
    lastInkSent = now
    send({
      t: 'ink',
      points: live.value.points.slice(-MAX_STROKE_POINTS * 2),
      color: s.color,
      width: s.width,
    })
  }
}

function onPenUp(e: PointerEvent) {
  if (e.pointerType === 'touch') touches.delete(e.pointerId)
  const s = live.value
  live.value = null
  if (!s) return
  send({ t: 'ink_end' })
  // Toleransi sekitar setengah piksel layar pada zoom sekarang.
  const points = simplify(s.points, 0.5 / view.value.zoom).slice(0, MAX_STROKE_POINTS * 2)
  const stroke = { ...s, points }
  pendingInk.value = [...pendingInk.value, stroke]
  penChain = penChain
    .then(() => saveStroke(stroke))
    .finally(() => {
      pendingInk.value = pendingInk.value.filter((p) => p !== stroke)
    })
}

// Goresan masuk objek sesi bila masih muat; kalau tidak, sesi memulai objek baru.
function fits(obj: Card | undefined, stroke: PenStroke) {
  if (!obj) return false
  const c = obj.content as DrawingContent
  if (c.strokes.length >= MAX_STROKES || drawingPoints(c) + stroke.points.length / 2 > MAX_DRAWING_POINTS)
    return false
  const abs = c.strokes.map((k) => ({ ...k, points: k.points.map((v, i) => v + (i % 2 ? obj.y : obj.x)) }))
  const box = strokesBox([...abs, stroke])
  return !!box && box.w <= DRAWING_SPACE && box.h <= DRAWING_SPACE
}

async function saveStroke(stroke: PenStroke) {
  const obj = penObject.value ? byId.value.get(penObject.value) : undefined
  try {
    if (obj && fits(obj, stroke)) {
      const res = await saving(() => drawingOp(bid.value, obj.id, { op: 'add', stroke }))
      if (res) upsert([res.card])
      return
    }
    const id = newId()
    const res = await saving(() => createDrawing(bid.value, id, stroke))
    if (!res) return
    upsert([res.card])
    record({ kind: 'create', ids: [id] })
    if (penObject.value) send({ t: 'unlock', card: penObject.value })
    // Objek sesi dikunci: penghapus orang lain di objek ini ditolak dengan nama kita.
    penObject.value = penOn.value ? id : null
    if (penObject.value) send({ t: 'lock', card: id })
  } catch (e) {
    if (e instanceof ApiError) showToast(e.message)
  }
}

async function undoStroke() {
  const obj = penObject.value ? byId.value.get(penObject.value) : undefined
  if (!obj) return
  const n = (obj.content as DrawingContent).strokes.length
  await penChain
  if (n <= 1) {
    const res = await deleteIds([obj.id]).catch(() => undefined)
    if (res) {
      removeLocal([obj.id])
      penObject.value = null
    }
    return
  }
  try {
    const res = await saving(() => drawingOp(bid.value, obj.id, { op: 'remove', index: n - 1 }))
    if (res) upsert([res.card])
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

function inkPath(points: number[]) {
  let d = ''
  for (let i = 0; i + 1 < points.length; i += 2) d += `${i ? 'L' : 'M'}${points[i]} ${points[i + 1]}`
  return points.length === 2 ? `${d}h0.1` : d
}

const inkLayer = computed(() => [
  ...pendingInk.value,
  ...(live.value ? [live.value] : []),
  ...Object.values(remoteInk.value),
])

// Ganti warna semua goresan objek gambar terpilih.
async function recolorDrawings(color: string) {
  for (const id of selected.value) {
    if (byId.value.get(id)?.kind !== 'drawing') continue
    try {
      const res = await saving(() => drawingOp(bid.value, id, { op: 'color', color }))
      if (res) upsert([res.card])
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) showToast(e.message)
    }
  }
}
const onlyDrawings = computed(
  () => selected.value.size > 0 && [...selected.value].every((id) => byId.value.get(id)?.kind === 'drawing'),
)

// ---------------------------------------------------------------------------------------------------------------
// Berkas dan gambar (W3): pilih, tempel, atau seret berkas dari komputer ke kanvas. Satu berkas per waktu.

const fileInput = ref<HTMLInputElement | null>(null)
const allowedExt = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'csv',
]
const acceptFiles = [...allowedExt.map((e) => `.${e}`), 'image/*'].join(',')
const MAX_FILE = 50 * 1024 * 1024
const uploadStatus = ref('')
let uploadBusy = false
const uploadWaiting: { file: File; at: { x: number; y: number } }[] = []

function precheckFile(f: File): string | null {
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : ''
  if (!allowedExt.includes(ext))
    return `${f.name} tidak bisa diunggah. Gunakan JPG, PNG, WebP, GIF, PDF, dokumen Office, TXT, atau CSV.`
  if (f.size === 0) return `${f.name} kosong.`
  if (f.size > MAX_FILE) return `${f.name} berukuran ${formatBytes(f.size)}, melebihi batas 50 MB.`
  return null
}

function onFilePicked(e: Event) {
  const el = e.target as HTMLInputElement
  uploadFiles([...(el.files ?? [])], toolAt)
  el.value = ''
}

function uploadFiles(files: File[], at?: { x: number; y: number }) {
  if (!canWrite.value || !files.length) return
  const base = at ?? centerWorld()
  const bad: string[] = []
  files.forEach((file, i) => {
    const err = precheckFile(file)
    if (err) bad.push(err)
    else uploadWaiting.push({ file, at: { x: base.x + i * 24, y: base.y + i * 24 } })
  })
  if (bad.length) showToast(bad.join(' '))
  void runUploads()
}

async function runUploads() {
  if (uploadBusy) return
  uploadBusy = true
  const made: string[] = []
  try {
    for (let item = uploadWaiting.shift(); item; item = uploadWaiting.shift()) {
      const { file, at } = item
      const dim = defaultSize[file.type.startsWith('image/') ? 'image' : 'file']
      const left = uploadWaiting.length
      uploadStatus.value = `Mengunggah ${file.name}${left ? `, ${left} lagi menunggu` : ''}`
      try {
        const card = await uploadFile(
          bid.value,
          {
            id: newId(),
            x: clamp(snap(at.x - dim.w / 2, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
            y: clamp(snap(at.y - dim.h / 2, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
            w: dim.w,
            h: dim.h,
          },
          file,
          (p) =>
            (uploadStatus.value = `Mengunggah ${file.name} (${Math.round(p * 100)}%)${left ? `, ${left} lagi menunggu` : ''}`),
        ).promise
        upsert([card])
        made.push(card.id)
      } catch (e) {
        showToast(`${file.name}: ${e instanceof ApiError ? e.message : 'unggahan gagal.'}`)
      }
    }
  } finally {
    uploadBusy = false
    uploadStatus.value = ''
  }
  if (made.length) {
    record({ kind: 'create', ids: made })
    select(made)
    announce.value = `${made.length} berkas diunggah.`
  }
}

// Seret berkas dari komputer ke kanvas: kartu muncul di titik lepas.
const fileOver = ref(false)
function hasFiles(e: DragEvent) {
  return !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
}
function onDragOver(e: DragEvent) {
  if (!canWrite.value || !hasFiles(e)) return
  e.preventDefault()
  fileOver.value = true
}
function onDrop(e: DragEvent) {
  fileOver.value = false
  if (!canWrite.value || !hasFiles(e) || !canvas.value) return
  e.preventDefault()
  const files = [...(e.dataTransfer?.files ?? [])]
  // Berkas dilepas di atas kartu gambar atau berkas yang terpilih: berkasnya diganti (revisi 50).
  const id = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>(
    '[data-card]',
  )?.dataset.card
  const target = id && selected.value.has(id) ? byId.value.get(id) : undefined
  if (files.length === 1 && (target?.kind === 'image' || target?.kind === 'file')) {
    replaceCardFile(target.id, files[0]!)
    return
  }
  const r = canvas.value.getBoundingClientRect()
  uploadFiles(files, toWorld(view.value, e.clientX - r.left, e.clientY - r.top))
}

// ---------------------------------------------------------------------------------------------------------------
// Tautan (W3): pratinjau diambil server; bila pratinjau gagal, kartu tetap dibuat dengan alamatnya saja.

const linkOpen = ref(false)
const linkBusy = ref(false)
const linkError = ref('')

async function submitLink(url: string) {
  if (!url) return
  // Pesan langsung tanpa memanggil server; server tetap memeriksa hal yang sama.
  if (!/^https?:\/\/[^/\s]/i.test(url)) {
    linkError.value = 'Kartu tautan hanya untuk alamat http:// atau https://.'
    return
  }
  linkBusy.value = true
  linkError.value = ''
  let previewId = ''
  let note = ''
  try {
    const p = (await fetchPreview(url)).preview
    previewId = p.id
    if (p.status !== 'ok') note = p.message
  } catch (e) {
    note = e instanceof ApiError ? e.message : 'Pratinjau tidak bisa diambil.'
  }
  try {
    const res = await createCard(bid.value, {
      id: newId(),
      kind: 'link',
      ...placeAt('link', toolAt),
      color: '',
      content: { url, preview_id: previewId },
    })
    upsert([res.card])
    record({ kind: 'create', ids: [res.card.id] })
    select([res.card.id])
    linkOpen.value = false
    if (note) showToast(`Tautan ditambahkan tanpa pratinjau. ${note}`)
    else announce.value = 'Tautan ditambahkan.'
  } catch (e) {
    linkError.value = e instanceof ApiError ? e.message : 'Tautan gagal ditambahkan. Periksa koneksi.'
  } finally {
    linkBusy.value = false
  }
}

function placeAt(kind: CardKind, at?: { x: number; y: number }) {
  const dim = defaultSize[kind]
  const c = at ?? centerWorld()
  return {
    x: clamp(snap(c.x - dim.w / 2, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
    y: clamp(snap(c.y - dim.h / 2, snapOn.value), -COORD_LIMIT, COORD_LIMIT),
    w: dim.w,
    h: dim.h,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Bentuk dan diagram (W5)

const shapePaletteOpen = ref(false)
async function addShape(e: PaletteEntry) {
  shapePaletteOpen.value = false
  const t = e.shape
  const card = await addCard('shape', toolAt, newShapeContent(t, e.variant), { w: e.w, h: e.h })
  // Batas sistem (revisi 53) langsung ke paling belakang supaya aktor, use case, dan garisnya tetap di atasnya.
  if (card && t === 'uml_system') {
    const z = Math.min(...cards.value.filter((c) => c.id !== card.id).map((c) => c.z), card.z) - 1
    patchLocal(card.id, { z })
    void sendGeometry([{ id: card.id, z }])
  }
}

// Panel gaya bentuk: juga jalur keyboard untuk putar dan ukuran.
const shapeStyleId = ref<string | null>(null)
const shapeStyleCard = computed(() =>
  shapeStyleId.value ? (byId.value.get(shapeStyleId.value) ?? null) : null,
)
// Isi bentuk dari panel Gaya bentuk atau dari pembatas lane (di luar mode edit) satu langkah undo, seperti
// shapeChange; ketikan di mode edit dicatat saat editor ditutup.
function recordContent(id: string, after: Card['content']) {
  const c = byId.value.get(id)
  if (!c) return
  // Versi langkah diambil dari jawaban simpan, bukan ditebak dari versi kartu saat ini: aksi beruntun yang lebih
  // cepat dari jawaban server (revisi 57a: ketik, Tab, ketik di editor tabel) dan siaran realtime perubahan sendiri
  // yang tiba lebih dulu membuat tebakan itu meleset, dan rantai undo putus. Tebakan hanya dipakai sampai jawaban
  // datang.
  const step: Extract<Step, { kind: 'content' }> = {
    kind: 'content',
    id,
    before: c.content,
    after,
    version: c.content_version + 1 + (pendingContent.get(id) ?? 0),
  }
  record(step)
  void onContent(id, after).then((v) => {
    if (v === undefined || step.base !== undefined) return
    step.base = v - 1
    step.version = v
  })
}
function onCardContent(id: string, after: Card['content']) {
  if (convertCallout(id, after as ShapeContent)) return
  if (actionEdited((after as ShapeContent).shape)) saveTable(id, after as ShapeContent)
  else if (editingId.value === id || finishing.has(id)) onContent(id, after)
  else recordContent(id, after)
}
// Revisi 57d5: callout lama tanpa ekor yang ujung ekornya digeser menjadi callout berekor. Badan lama 75 persen tinggi
// kartu, badan berekor seluas kartu, jadi tinggi kartu dikecilkan ke tinggi badan lama dan ujung ekor dihitung ulang
// terhadap kotak baru; isi dan tinggi satu langkah undo.
function convertCallout(id: string, after: ShapeContent): boolean {
  const c = byId.value.get(id)
  const before = c?.kind === 'shape' ? (c.content as ShapeContent) : null
  if (!c || !before || after.shape !== 'callout' || !after.tail || before.tail || editingId.value === id)
    return false
  if (c.locked) {
    showToast(`Callout terkunci. Buka kunci dulu (${keyLabel('lock')}) untuk mengarahkan ekornya.`)
    return true
  }
  const h = Math.max(MIN_SIZE, Math.round(c.h * 0.75))
  asOneStep(() => {
    applyLayout([{ id, after: anchoredHeight(c, h) }])
    recordContent(id, { ...after, tail: clampTail({ x: after.tail!.x, y: (after.tail!.y * c.h) / h }) })
  })
  return true
}
// Revisi 57d5: tujuan konektor halaman lain. Kartu di papan ini dipilih dan dipusatkan; papan dibuka. Hanya kartu dan
// papan di aplikasi ini (server menolak bentuk lain), jadi tidak ada tautan keluar.
const linkFor = ref<string | null>(null)
const linkForCard = computed(() => (linkFor.value ? (byId.value.get(linkFor.value) ?? null) : null))
const linkCards = computed(() =>
  shownCards.value.filter((c) => c.id !== linkFor.value).map((c) => ({ id: c.id, name: cardLabel(c) })),
)
const offpageLink = (c: Card | undefined) =>
  c?.kind === 'shape' && (c.content as ShapeContent).shape === 'fc_offpage'
    ? (c.content as ShapeContent).link
    : undefined
function onPickLink(link: ShapeLink) {
  const c = linkForCard.value
  linkFor.value = null
  if (!c || !canWrite.value) return
  recordContent(c.id, { ...(c.content as ShapeContent), link })
  announce.value = 'Tautan disimpan.'
}
function unlink(c: Card) {
  const next = { ...(c.content as ShapeContent) }
  delete next.link
  recordContent(c.id, next)
  announce.value = 'Tautan dilepas.'
}
async function followLink(c: Card) {
  const link = offpageLink(c)
  if (!link) return
  // Tujuan yang sudah di Tempat sampah, dipindah, atau tidak boleh dibuka: pengguna tetap di papan ini dengan pesan,
  // bukan dibawa ke halaman galat. Daftar papan dari server hanya memuat papan aktif yang boleh dilihat.
  if (link.kind === 'board') {
    let open = false
    try {
      open = (await listBoards()).boards.some((b) => b.id === link.id)
    } catch {
      showToast('Daftar papan gagal dimuat. Periksa koneksi, lalu coba lagi.')
      return
    }
    if (!open) {
      showToast(
        'Papan tujuan sudah tidak ada (mungkin di Tempat sampah) atau tidak bisa kamu buka. Ganti tujuan tautannya.',
      )
      return
    }
    router.push({ name: 'whiteboard-board', params: { id: link.id } })
    return
  }
  if (!byId.value.has(link.id)) {
    showToast(
      'Kartu tujuan sudah tidak ada di papan ini (dihapus atau dipindah ke papan lain). Ganti tujuan tautannya.',
    )
    return
  }
  select([link.id])
  await focusCard(link.id)
  announce.value = `Pindah ke ${cardName(link.id)}.`
}

// Tabel ERD (revisi 57a): setiap aksi di editor (ketikan satu isian, tambah, hapus, urutan, kunci) satu langkah
// undo, juga selama mode edit; tinggi kartu mengikuti jumlah baris dalam langkah yang sama. Kartu terkunci tidak bisa
// berubah ukuran, jadi menambah atau menghapus kolomnya ditolak; isi kolomnya tetap bisa diubah.
function saveTable(id: string, after: ShapeContent) {
  const c = byId.value.get(id)
  if (!c || !canWrite.value) return
  // Garis waktu, corong, dan chevron (revisi 57c) juga satu langkah per aksi, tanpa perubahan tinggi.
  if (after.shape !== 'erd_table') return recordContent(id, after)
  const h = erdHeight(after.rows?.length ?? 0)
  if (c.h !== h && c.locked) {
    showToast(`Tabel terkunci. Buka kunci dulu (${keyLabel('lock')}) untuk menambah atau menghapus kolom.`)
    return
  }
  asOneStep(() => {
    if (c.h !== h) applyLayout([{ id, after: anchoredHeight(c, h) }])
    recordContent(id, after)
  })
}
function onShapeStyle(c: ShapeContent) {
  const id = shapeStyleId.value
  if (!id) return
  if (c.shape !== 'uml_class') return recordContent(id, c)
  // Ukuran huruf, varian (enum tanpa metode), dan jenis bentuk mengubah tinggi isi kelas: satu langkah undo.
  void asOneStepAsync(async () => {
    recordContent(id, c)
    await nextTick()
    const card = byId.value.get(id)
    const h = card && !card.locked ? classHeight(id) : null
    if (card && h && h !== card.h) applyLayout([{ id, after: anchoredHeight(card, h) }])
  })
}
const isCheckbox = (c: Card) => (c.content as ShapeContent).shape === 'wf_checkbox'
function toggleCheckbox(c: Card) {
  const lock = remoteLocks.value[c.id]
  if (lock && lock.id !== myId.value) {
    showToast(`${lock.name} sedang mengedit kartu ini. Coba lagi sesudah selesai.`)
    return
  }
  const sc = c.content as ShapeContent
  const on = sc.variant !== 'checked'
  recordContent(c.id, { ...sc, variant: on ? 'checked' : 'unchecked' })
  announce.value = on ? 'Kotak centang dicentang.' : 'Centang dilepas.'
}
// Revisi 57d2: tinggi kelas UML mengikuti isinya. Teks berformat dan bungkus barisnya tidak bisa dihitung tanpa
// merender, jadi tinggi diukur dari DOM kartu (pada lebar w bila diberikan, untuk ubah lebar yang belum dirender).
// Hanya klien yang mengubah kelas itu yang mengukur dan menyimpan, supaya penonton tidak ikut menulis ukuran. Null
// bila kartu tidak sedang dirender.
function classHeight(id: string, w?: number): number | null {
  const el = canvas.value?.querySelector<HTMLElement>(`[data-card="${id}"] [data-class-body]`)
  if (!el) return null
  const s = el.style
  s.bottom = 'auto'
  if (w !== undefined) {
    s.right = 'auto'
    s.width = `${w}px`
  }
  const h = el.offsetHeight
  s.bottom = s.right = s.width = ''
  return clamp(h, MIN_SIZE, MAX_SIZE)
}
const isClassCard = (c: Card | undefined) =>
  c?.kind === 'shape' && (c.content as ShapeContent).shape === 'uml_class'
// Selama mengetik, tinggi kelas ikut isi langsung (tanpa langkah undo); finishEdit mencatat perubahan tinggi
// sepanjang sesi edit bersama isinya. Kartu terkunci tidak berubah ukuran (server menolaknya).
function fitClassLive(id: string) {
  const c = byId.value.get(id)
  if (editingId.value !== id || !isClassCard(c) || c!.locked) return
  const h = classHeight(id)
  if (!h || h === c!.h) return
  patchClassHeight(c!, h)
}
function patchClassHeight(c: Card, h: number) {
  const g = anchoredHeight(c, h)
  patchLocal(c.id, g)
  recentGeom.set(c.id, Date.now())
  void sendGeometry([{ id: c.id, ...g }])
}
// Tinggi baru dengan tepi atas bentuk tetap di tempatnya, juga saat bentuk diputar (revisi 57d3). Putaran berporos di
// pusat kartu, jadi tanpa ini menambah tinggi menggeser pusat setengah selisihnya lurus ke bawah dan kelas atau tabel
// yang diputar bergeser miring dari tempatnya.
function anchoredHeight(
  c: Pick<Card, 'x' | 'y' | 'h' | 'kind' | 'content'>,
  h: number,
): { x?: number; y?: number; h: number } {
  const rot = c.kind === 'shape' ? (c.content as ShapeContent).rotation || 0 : 0
  if (!rot) return { h }
  const dh = h - c.h
  const r = rotatePoint({ x: 0, y: dh / 2 }, { x: 0, y: 0 }, rot)
  return { x: Math.round(c.x + r.x), y: Math.round(c.y + r.y - dh / 2), h }
}
// Tambah lane (revisi 54b): lane baru seukuran rata-rata dan pool atau swimlane bertambah sepanjang itu, supaya lane
// lain tidak menyempit. Isi dan ukuran satu langkah undo.
function addLaneTo(id: string) {
  const c = byId.value.get(id)
  const sc = c?.content as ShapeContent | undefined
  const orient = sc ? laneOrient(sc.shape) : null
  if (!c || !sc || !orient || !canWrite.value) return
  if (c.locked) {
    lockedToast(1)
    return
  }
  const { lanes, grow } = addLane(sc.lanes ?? [], orient === 'rows' ? c.h : c.w)
  if (!grow) {
    showToast('Lane sudah 20, batasnya.')
    return
  }
  asOneStep(() => {
    applyLayout([
      {
        id,
        after:
          orient === 'rows'
            ? { h: clamp(c.h + grow, MIN_SIZE, MAX_SIZE) }
            : { w: clamp(c.w + grow, MIN_SIZE, MAX_SIZE) },
      },
    ])
    recordContent(id, { ...sc, lanes })
  })
  announce.value = `Lane ${lanes.length} ditambahkan.`
}
// Revisi 56: lane di kanvas. Lane di titik dunia (klik kanan), kotak lane di dunia, dan kartu yang seluruhnya ada di
// dalam satu lane (anggota wadah yang jatuh di lane itu).
let menuLane: { id: string; index: number } | null = null
const laneEdit = ref<{ id: string; index: number | 'title' | 'address'; nonce: number } | null>(null)
const laneConfirm = ref<{ id: string; index: number; count: number; label: string } | null>(null)
function laneAtPoint(id: string, p: Pt): { id: string; index: number } | null {
  const c = shownById.value.get(id)
  const sc = c?.kind === 'shape' ? (c.content as ShapeContent) : null
  const orient = sc ? laneOrient(sc.shape) : null
  if (!c || !sc || !orient || (rotations.value.get(id) ?? 0) !== 0) return null
  const i = laneIndexAt(
    sc.lanes ?? [],
    c.w,
    c.h,
    orient,
    { x: p.x - c.x, y: p.y - c.y },
    laneBandOf(sc.shape),
  )
  return i === null ? null : { id, index: i }
}
function laneWorldBoxes(c: Card) {
  const sc = c.content as ShapeContent
  const orient = laneOrient(sc.shape)!
  return laneBoxes(sc.lanes ?? [], c.w, c.h, orient, laneBandOf(sc.shape)).map((b) => ({
    ...b,
    x: c.x + b.x,
    y: c.y + b.y,
  }))
}
function cardsInLane(c: Card, box: Rect): Card[] {
  return shownCards.value.filter((k) => {
    if (k.id === c.id || k.column_id || k.z <= c.z) return false
    const b = rotatedBounds(k, rotations.value.get(k.id) ?? 0)
    return (
      b.x >= box.x - 0.5 &&
      b.y >= box.y - 0.5 &&
      b.x + b.w <= box.x + box.w + 0.5 &&
      b.y + b.h <= box.y + box.h + 0.5
    )
  })
}
// Hapus lane: bila berisi kartu, tanya dulu; kartunya tidak ikut terhapus dan tetap di posisinya.
function deleteLane(id: string, i: number, confirmed = false) {
  const c = byId.value.get(id)
  const sc = c?.content as ShapeContent | undefined
  if (!c || !sc?.lanes || sc.lanes.length <= 1 || !canWrite.value) return
  const inside = cardsInLane(c, laneWorldBoxes(c)[i]!)
  if (inside.length && !confirmed) {
    laneConfirm.value = { id, index: i, count: inside.length, label: sc.lanes[i]?.label || `${i + 1}` }
    return
  }
  recordContent(id, { ...sc, lanes: removeLane(sc.lanes, i) })
  announce.value = 'Lane dihapus.'
}
// Naikkan atau turunkan lane: kartu di kedua lane ikut pindah bersama lane-nya; isi dan geseran satu langkah undo.
function moveLane(id: string, i: number, dir: -1 | 1) {
  const c = byId.value.get(id)
  const sc = c?.content as ShapeContent | undefined
  const j = i + dir
  if (!c || !sc?.lanes || j < 0 || j >= sc.lanes.length || !canWrite.value) return
  const rows = laneOrient(sc.shape) === 'rows'
  const boxes = laneWorldBoxes(c)
  const [a, b] = dir > 0 ? [i, j] : [j, i]
  const first = boxes[a]!
  const second = boxes[b]!
  const lenA = rows ? first.h : first.w
  const lenB = rows ? second.h : second.w
  const shift = (k: Card, d: number) => ({ id: k.id, after: rows ? { y: k.y + d } : { x: k.x + d } })
  const inA = cardsInLane(c, first)
  const inB = cardsInLane(c, second)
  const locked = [...inA, ...inB].filter((k) => k.locked).length
  if (locked) {
    lockedToast(locked)
    return
  }
  asOneStep(() => {
    const moves = [...inA.map((k) => shift(k, lenB)), ...inB.map((k) => shift(k, -lenA))]
    if (moves.length) applyLayout(moves)
    recordContent(id, { ...sc, lanes: swapLanes(sc.lanes!, i, j) })
  })
  announce.value = dir < 0 ? 'Lane dinaikkan.' : 'Lane diturunkan.'
}

function onShapeSize(sz: { w: number; h: number }) {
  const id = shapeStyleId.value
  const c = id ? byId.value.get(id) : undefined
  if (!id || !c) return
  const h = isClassCard(c) ? classHeight(id, sz.w) : null
  const after: Geo = h ? { ...sz, ...anchoredHeight({ ...c, w: sz.w } as Card, h) } : sz
  const box = { x: after.x ?? c.x, y: after.y ?? c.y, w: after.w ?? c.w, h: after.h ?? c.h }
  applyLayout([{ id, after }, ...boundaryFollow(id, box)])
}

// Jenis bentuk per kartu, untuk kotak port bentuk yang gambarnya lebih kecil dari kotaknya (batang fork, lingkaran).
const shapeKinds = computed(() => {
  const m = new Map<string, string>()
  for (const c of shownCards.value) if (c.kind === 'shape') m.set(c.id, (c.content as ShapeContent).shape)
  return m
})
const insetOf = (id: string, b: Rect) => portInset(shapeKinds.value.get(id), b.w, b.h)
// Id baris per tabel ERD, urut dari atas (revisi 57a), untuk garis yang menempel ke baris tertentu.
const tableRows = computed(() => {
  const m = new Map<string, string[]>()
  for (const c of shownCards.value)
    if (c.kind === 'shape' && (c.content as ShapeContent).shape === 'erd_table')
      m.set(
        c.id,
        ((c.content as ShapeContent).rows ?? []).map((r) => r.id),
      )
  return m
})
const rowKey = (id: string | null) => (id ? tableRows.value.get(id)?.join(',') : undefined)

// Sudut sementara selama pegangan putar diseret.
const rotateDraft = ref<{ id: string; deg: number } | null>(null)
const rotations = computed(() => {
  const m = new Map<string, number>()
  for (const c of shownCards.value)
    if (c.kind === 'shape') m.set(c.id, (c.content as ShapeContent).rotation || 0)
  if (rotateDraft.value) m.set(rotateDraft.value.id, rotateDraft.value.deg)
  return m
})

// Garis terpilih di kanvas (klik garisnya): Delete menghapus, Enter membuka panel gaya, Escape melepas.
const selectedConnector = ref<string | null>(null)
watch(selected, (s) => {
  if (s.size) selectedConnector.value = null
})
// Titik belok sementara selama diseret, sebelum disimpan.
const bendDraft = ref<{ id: string; points: [number, number][] } | null>(null)
// Urutan gambar kartu dan garis (revisi 53) dan z-index peringkatnya. Garis otomatis tepat di atas kartu ujung yang
// paling depan; z pecahan tidak lagi seri karena dibulatkan.
const layerOrder = computed(() => stackOrder(shownCards.value, visibleConnectors.value))
const layers = computed(() => stackRanks(layerOrder.value))
// Garis yang masukannya sama memakai objek lama, supaya menyeret kartu hanya me-render ulang garis yang menempel
// padanya (komponen garis lain menerima prop yang sama persis).
type LineKey = {
  c: Connector
  a?: Rect
  b?: Rect
  ra?: number
  rb?: number
  sa?: string
  sb?: string
  ka?: string
  kb?: string
  pts?: [number, number][]
  layer?: number
}
const lineCache = new Map<string, { key: LineKey; line: DrawnLine }>()
const sameBox = (p?: Rect, q?: Rect) =>
  p === q || (!!p && !!q && p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h)
const lines = computed<DrawnLine[]>(() => {
  const g = geomMap.value
  const rot = rotations.value
  const seen = new Set<string>()
  const out = visibleConnectors.value.flatMap((c) => {
    seen.add(c.id)
    const key: LineKey = {
      c,
      a: c.from ? g.get(c.from) : undefined,
      b: c.to ? g.get(c.to) : undefined,
      ra: c.from ? rot.get(c.from) : undefined,
      rb: c.to ? rot.get(c.to) : undefined,
      sa: c.from ? shapeKinds.value.get(c.from) : undefined,
      sb: c.to ? shapeKinds.value.get(c.to) : undefined,
      ka: rowKey(c.from),
      kb: rowKey(c.to),
      pts: bendDraft.value?.id === c.id ? bendDraft.value.points : undefined,
      layer: layers.value.get(c.id),
    }
    const hit = lineCache.get(c.id)
    if (
      hit &&
      hit.key.c === key.c &&
      sameBox(hit.key.a, key.a) &&
      sameBox(hit.key.b, key.b) &&
      hit.key.ra === key.ra &&
      hit.key.rb === key.rb &&
      hit.key.sa === key.sa &&
      hit.key.sb === key.sb &&
      hit.key.ka === key.ka &&
      hit.key.kb === key.kb &&
      hit.key.pts === key.pts &&
      hit.key.layer === key.layer
    )
      return [hit.line]
    const r = routeConnector(c, g, rot, key.pts, shapeKinds.value, tableRows.value)
    if (!r) {
      lineCache.delete(c.id)
      return []
    }
    const line: DrawnLine = {
      ...r,
      color: inkColor(c.style.color || 'tinta'),
      dash: c.style.line === 'dashed' ? '8 6' : c.style.line === 'dotted' ? '2 5' : undefined,
      label: c.label,
      label_start: c.label_start,
      label_end: c.label_end,
      layer: key.layer ?? 0,
    }
    lineCache.set(c.id, { key, line })
    return [line]
  })
  for (const id of lineCache.keys()) if (!seen.has(id)) lineCache.delete(id)
  return out
})
const selectedIsMessage = computed(
  () => connectors.value.find((c) => c.id === selectedConnector.value)?.geometry.route === 'message',
)
const selectedStops = computed(() =>
  canWrite.value && selectedConnector.value
    ? (lines.value.find((l) => l.id === selectedConnector.value)?.stops ?? null)
    : null,
)

// Port kartu terpilih untuk menarik garis baru: hanya satu kartu, bisa ditulis, tidak sedang diedit atau mode pena.
// Tambah bentuk tersambung (revisi 57d1): empat tombol 44 px di sisi bentuk terpilih (100 px layar dari tepi, di luar
// pegangan port 48 px dan area sentuhnya; atas 150 px karena pegangan putar) dan Ctrl+Enter. Bentuk baru memakai jenis, varian, dan gaya bentuk asal,
// diletakkan tanpa menimpa kartu lain (utils/wbQuickAdd.ts), dan disambung garis; bentuk dan garis satu langkah undo.
// Tidak untuk wadah (pool, swimlane, fragmen, batas sistem, bingkai), mind map (Tab), dan sequence (pesan).
const QUICK_OFFSET = 100
const DIR_LABEL: Record<Dir, string> = { right: 'kanan', down: 'bawah', left: 'kiri', up: 'atas' }
const quickSource = computed(() => {
  if (!canWrite.value || penOn.value || editingId.value || selected.value.size !== 1) return null
  const c = shownById.value.get([...selected.value][0]!)
  if (!c || c.kind !== 'shape' || c.column_id || mind.value.hidden.has(c.id)) return null
  const sh = (c.content as ShapeContent).shape
  return isContainer(c.content as ShapeContent) || isMindmap(sh) || isLifeline(sh) ? null : c
})
const quickAdds = computed(() => {
  const c = quickSource.value
  if (!c || connectDraft.value) return []
  const s = 44 / zoom.value
  const off = QUICK_OFFSET / zoom.value
  const at: Record<Dir, Pt> = {
    right: { x: c.x + c.w + off, y: c.y + c.h / 2 },
    down: { x: c.x + c.w / 2, y: c.y + c.h + off },
    left: { x: c.x - off, y: c.y + c.h / 2 },
    // Pegangan putar ada 100 px di atas bentuk, jadi tombol atas 150 px, di luar area sentuhnya.
    up: { x: c.x + c.w / 2, y: c.y - (QUICK_OFFSET + 50) / zoom.value },
  }
  // Tombol yang menimpa kartu lain tidak ditampilkan, supaya tidak menghalangi klik ke kartu itu; arah itu tetap bisa
  // lewat Ctrl+Enter atau menu, dan letak bentuk barunya menghindari kartu.
  const others = rendered.value.filter((k) => k.id !== c.id && k.kind !== 'drawing')
  return (Object.keys(at) as Dir[]).flatMap((dir) => {
    const box = { x: at[dir].x - s / 2, y: at[dir].y - s / 2, w: s, h: s }
    if (others.some((k) => intersects(box, k))) return []
    return [
      {
        dir,
        label: DIR_LABEL[dir],
        style: { left: `${box.x}px`, top: `${box.y}px`, width: `${s}px`, height: `${s}px` },
      },
    ]
  })
})
// Arah Ctrl+Enter: searah garis keluar terakhir bentuk itu (alur yang sedang dibuat), atau ke kanan.
function quickDir(id: string): Dir {
  const out = liveConnectors.value.filter((c) => c.from === id && c.to)
  const port = out.at(-1)?.geometry.from.port
  return port === 'bottom' ? 'down' : port === 'left' ? 'left' : port === 'top' ? 'up' : 'right'
}
async function addConnected(dir: Dir) {
  const src = quickSource.value
  if (!src) return
  const sc = src.content as ShapeContent
  const content: ShapeContent = {
    ...newShapeContent(sc.shape, sc.variant),
    fill: sc.fill,
    stroke: sc.stroke,
    stroke_width: sc.stroke_width,
    stroke_style: sc.stroke_style,
    font_size: sc.font_size,
    align: sc.align,
  }
  // Kartu lain sebagai penghalang, kecuali wadah yang memuat bentuk asal (bentuk baru boleh ikut di dalamnya).
  const inside = (o: Rect) =>
    o.x <= src.x && o.y <= src.y && o.x + o.w >= src.x + src.w && o.y + o.h >= src.y + src.h
  const obstacles = shownCards.value.filter(
    (c) =>
      c.id !== src.id &&
      !mind.value.hidden.has(c.id) &&
      !(c.kind === 'shape' && isContainer(c.content as ShapeContent) && inside(c)),
  )
  const r = placeNext(src, dir, { w: src.w, h: src.h }, obstacles)
  let made: string | null = null
  await asOneStepAsync(async () => {
    const res = await saving(() =>
      createCard(bid.value, {
        id: newId(),
        kind: 'shape',
        ...r,
        color: src.color ?? '',
        content,
        ...(src.style ? { style: src.style } : {}),
      }),
    ).catch(() => undefined)
    if (!res) return
    upsert([res.card])
    record({ kind: 'create', ids: [res.card.id] })
    made = res.card.id
    const erd = sc.shape === 'erd_table'
    const line = await saving(() =>
      createConnector(bid.value, {
        from: src.id,
        to: res.card.id,
        style: erd
          ? { ...erdEnds(src.id, undefined, res.card.id, undefined), line: 'solid', color: '' }
          : { start: 'none', end: 'arrow', line: 'solid', color: '' },
        geometry: {
          from: { port: DIR_PORTS[dir].from },
          to: { port: DIR_PORTS[dir].to },
          route: 'orthogonal',
          points: [],
        },
      }),
    ).catch(() => undefined)
    if (line) {
      upsertConnectors([line.connector])
      record({ kind: 'connectors', ids: [line.connector.id], batches: [] })
    }
  })
  if (!made) return
  select([made])
  void focusCard(made)
  announce.value = `Bentuk baru ditambahkan di ${DIR_LABEL[dir]} dan disambung garis.`
}
const connectDraft = ref<{ card: string; port: Port; at: Pt; row?: string } | null>(null)
const PORT_OFFSET = 48
const portHandles = computed(() => {
  if (!canWrite.value || penOn.value || editingId.value || selected.value.size !== 1) return []
  const id = [...selected.value][0]!
  const card = shownById.value.get(id)
  const b = geomMap.value.get(id)
  if (!card || !b || card.kind === 'drawing' || card.kind === 'column' || card.column_id) return []
  const rot = rotations.value.get(id) ?? 0
  // Pegangan port 48 px layar di luar tepi, searah port: di tepi kartu ada pegangan ubah ukuran 44 px yang sama
  // letaknya, dan klik di sana harus mengubah ukuran, bukan menarik garis. Garis tetap menempel di port aslinya.
  const out = PORT_OFFSET / zoom.value
  return portsFor(card.kind === 'shape').map((port) => {
    const { p, dir } = portPoint(b, port as Exclude<Port, 'auto'>, rot, insetOf(id, b))
    return { card: id, port, p, h: { x: p.x + dir.x * out, y: p.y + dir.y * out } }
  })
})
const tempLine = computed(() => {
  const d = connectDraft.value
  if (!d) return null
  const b = geomMap.value.get(d.card)
  if (!b) return null
  const rot = rotations.value.get(d.card) ?? 0
  const atRow = d.row
    ? rowPortPoint(b, tableRows.value.get(d.card) ?? [], d.row, d.port === 'left' ? 'left' : 'right', rot)
    : null
  return {
    a: atRow?.p ?? portPoint(b, d.port as Exclude<Port, 'auto'>, rot, insetOf(d.card, b)).p,
    b: d.at,
  }
})

function worldOf(e: PointerEvent): Pt {
  const p = local(e)
  return toWorld(view.value, p.x, p.y)
}

function onPortDown(card: string, port: Port, e: PointerEvent, row?: string) {
  if (!canWrite.value) return
  gesture = { kind: 'connect', card, port }
  connectDraft.value = { card, port, at: worldOf(e), row }
  begin(e)
}
// Pegangan port baris di editor tabel ERD (revisi 57a): editor ditutup (isinya sudah tersimpan per aksi), lalu garis
// ditarik dari baris itu.
function onRowPort(card: string, row: string, side: 'left' | 'right', e: PointerEvent) {
  if (editingId.value === card) void stopEdit()
  onPortDown(card, side, e, row)
}

// Kartu paling atas di titik dunia (selain yang dikecualikan), beserta port terdekatnya bila cukup dekat.
function cardAt(at: Pt, except: string): { id: string; port: Port; row?: string } | null {
  // Yang paling depan menurut urutan tumpuk (revisi 54d): sebelumnya yang terakhir di urutan baca, jadi wadah besar
  // di belakang (fragmen, pool) bisa menang dari kartu yang terlihat di atasnya.
  const hit = rendered.value
    .filter(
      (c) =>
        c.id !== except &&
        c.kind !== 'drawing' &&
        at.x >= c.x &&
        at.x <= c.x + c.w &&
        at.y >= c.y &&
        at.y <= c.y + c.h,
    )
    .sort((p, q) => (layers.value.get(q.id) ?? 0) - (layers.value.get(p.id) ?? 0))[0]
  if (!hit) return null
  const b = geomMap.value.get(hit.id) ?? hit
  const rot = rotations.value.get(hit.id) ?? 0
  // Dilepas di baris tabel ERD (revisi 57a): ujung menempel ke baris itu, di sisi yang lebih dekat.
  const sc = hit.kind === 'shape' ? (hit.content as ShapeContent) : null
  if (sc?.shape === 'erd_table') {
    const q = rotatePoint(at, boxCenter(b), -rot)
    const i = rowAt(sc.rows?.length ?? 0, q.y - b.y)
    if (i !== null) return { id: hit.id, port: q.x < b.x + b.w / 2 ? 'left' : 'right', row: sc.rows![i]!.id }
  }
  let port: Port = 'auto'
  let best = 28 / view.value.zoom
  for (const pt of portsFor(hit.kind === 'shape')) {
    const p = portPoint(b, pt as Exclude<Port, 'auto'>, rot, insetOf(hit.id, b)).p
    const dist = Math.hypot(p.x - at.x, p.y - at.y)
    if (dist < best) {
      best = dist
      port = pt
    }
  }
  return { id: hit.id, port }
}

async function finishConnect(at: Pt) {
  const d = connectDraft.value
  connectDraft.value = null
  if (!d) return
  const from = byId.value.get(d.card)
  if (!from) return
  const near = portHandles.value.find((h) => Math.hypot(h.h.x - at.x, h.h.y - at.y) < 8 / view.value.zoom)
  if (near && near.card === d.card) return
  const target = cardAt(at, d.card)
  const toShape = target ? byId.value.get(target.id)?.kind === 'shape' : false
  // Lifeline ke lifeline: pesan sequence mendatar di tinggi titik lepas (revisi 54d).
  const message =
    !!target && isLifeline(shapeKinds.value.get(d.card)) && isLifeline(shapeKinds.value.get(target.id))
  // Mind map (revisi 54f): melengkung tanpa panah bila salah satu ujungnya bentuk mind map.
  const mind =
    isMindmap(shapeKinds.value.get(d.card)) || (!!target && isMindmap(shapeKinds.value.get(target.id)))
  const route = message
    ? 'message'
    : mind
      ? 'curved'
      : from.kind === 'shape' || toShape
        ? 'orthogonal'
        : 'straight'
  const erd =
    !!target &&
    shapeKinds.value.get(d.card) === 'erd_table' &&
    shapeKinds.value.get(target.id) === 'erd_table'
  try {
    const res = await saving(() =>
      createConnector(bid.value, {
        from: d.card,
        to: target?.id ?? '',
        style: erd
          ? { ...erdEnds(d.card, d.row, target!.id, target!.row), line: 'solid', color: '' }
          : { start: 'none', end: mind ? 'none' : 'arrow', line: 'solid', color: '' },
        geometry: {
          from: { port: d.port, ...(d.row ? { row: d.row } : {}) },
          to: target
            ? { port: target.port, ...(target.row ? { row: target.row } : {}) }
            : { port: '', x: Math.round(at.x), y: Math.round(at.y) },
          route,
          points: message ? [[0, messageOffset(from.id, at.y)]] : [],
        },
      }),
    )
    if (!res) return
    upsertConnectors([res.connector])
    record({ kind: 'connectors', ids: [res.connector.id], batches: [] })
    select([])
    selectedConnector.value = res.connector.id
    announce.value = target ? 'Garis ditambahkan.' : 'Garis ditambahkan dengan ujung bebas.'
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

function onBendDown(index: number, insert: boolean, e: PointerEvent) {
  const id = selectedConnector.value
  const c = id ? connectors.value.find((x) => x.id === id) : null
  if (!c || !canWrite.value) return
  // Titik tampil (sudah dipetakan elastis dari anchor), bukan angka tersimpan, supaya titik tidak melompat.
  const shown = lines.value.find((l) => l.id === c.id)?.stops.slice(1, -1) ?? []
  const pts = shown.map((q) => [Math.round(q.x), Math.round(q.y)] as [number, number])
  const at = worldOf(e)
  if (insert) pts.splice(index, 0, [Math.round(at.x), Math.round(at.y)])
  gesture = { kind: 'bend', id: c.id, index }
  bendDraft.value = { id: c.id, points: pts }
  begin(e)
}

// Ujung crow's foot awal garis antar tabel ERD (revisi 57a): sisi kunci primer "tepat satu", sisi lain "banyak".
// Garis dari baris PK ke baris yang bukan PK dibalik; tanpa PK dianggap FK ke PK (arah tarik yang paling umum).
function erdEnds(from: string, fromRow: string | undefined, to: string, toRow: string | undefined) {
  const keys = (card: string, row?: string) =>
    ((byId.value.get(card)?.content as ShapeContent | undefined)?.rows ?? []).find((r) => r.id === row)
      ?.keys ?? []
  const pkFrom = keys(from, fromRow).includes('pk')
  const pkTo = keys(to, toRow).includes('pk')
  return pkFrom && !pkTo
    ? { start: 'cf_one' as const, end: 'cf_many' as const }
    : { start: 'cf_many' as const, end: 'cf_one' as const }
}

// Titik belok disimpan bersama pusat ujung saat itu (anchor), supaya garis ikut elastis saat kartunya digeser
// (utils/wbShapes.ts elastic). Titik yang segaris dibuang; garis lurus yang diberi titik belok menjadi Bebas.
async function saveBends(id: string, points: [number, number][]) {
  const c = connectors.value.find((x) => x.id === id)
  const l = lines.value.find((x) => x.id === id)
  if (!c || !l) return
  // Pesan sequence: hanya tingginya, sebagai jarak dari atas lifeline asal; tanpa anchor dan tanpa rapikan titik.
  if (c.geometry.route === 'message' && c.from) {
    const y = points[0]?.[1]
    if (y === undefined) return
    await onConnectorUpdate(id, { geometry: { ...c.geometry, points: [[0, messageOffset(c.from, y)]] } })
    return
  }
  const kept = simplifyBends([l.start, ...points.map(([x, y]) => ({ x, y })), l.end]).map(
    (q) => [q.x, q.y] as [number, number],
  )
  const end = (card: string | null, e: { x?: number; y?: number }): [number, number] => {
    const b = card ? geomMap.value.get(card) : undefined
    return b ? [b.x + b.w / 2, b.y + b.h / 2] : [e.x ?? 0, e.y ?? 0]
  }
  const route = c.geometry.route === 'straight' && kept.length ? 'bebas' : c.geometry.route
  await onConnectorUpdate(id, {
    geometry: {
      ...c.geometry,
      route,
      points: kept,
      anchor: [end(c.from, c.geometry.from), end(c.to, c.geometry.to)],
    },
  })
}

// Tinggi pesan sebagai jarak dari atas kartu asal, paling atas tepat di bawah kepala lifeline.
function messageOffset(from: string, y: number): number {
  const b = byId.value.get(from)
  if (!b) return MESSAGE_DEFAULT_Y
  const head =
    shapeKinds.value.get(from) === 'uml_lifeline_actor'
      ? 110
      : shapeKinds.value.get(from) === 'uml_lifeline'
        ? 64
        : 0
  return Math.round(clamp(y - b.y, head, Math.max(head, b.h)))
}

// Pesan ke diri sendiri dari lifeline atau activation bar terpilih (menu Aksi dan klik kanan).
async function addSelfMessage(id: string) {
  try {
    const res = await saving(() =>
      createConnector(bid.value, {
        from: id,
        to: id,
        style: { start: 'none', end: 'arrow', line: 'solid', color: '' },
        geometry: { from: { port: 'auto' }, to: { port: 'auto' }, route: 'message', points: [[0, 120]] },
      }),
    )
    if (!res) return
    upsertConnectors([res.connector])
    record({ kind: 'connectors', ids: [res.connector.id], batches: [] })
    select([])
    selectedConnector.value = res.connector.id
    announce.value = 'Pesan ke diri sendiri ditambahkan. Seret pegangannya untuk mengatur tinggi.'
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

// Preset garis dari panel garis. Destroy juga mengakhiri lifeline tujuan dengan X; keduanya satu langkah undo.
async function applyPreset(id: string, presetId: string) {
  const p = LINE_PRESETS.find((x) => x.id === presetId)
  const c = connectors.value.find((x) => x.id === id)
  if (!p || !c) return
  const patch: ConnectorUpdate = {
    style: { ...c.style, line: p.line, start: p.start, end: p.end },
    ...(p.text !== undefined ? { label: p.text } : {}),
  }
  const target = c.to ? byId.value.get(c.to) : undefined
  const life = target?.kind === 'shape' ? (target.content as ShapeContent) : null
  const kill = p.destroy && life && (life.shape === 'uml_lifeline' || life.shape === 'uml_lifeline_actor')
  await asOneStepAsync(async () => {
    await onConnectorUpdate(id, patch)
    if (kill && target && life.variant !== 'destroyed')
      recordContent(target.id, { ...life, variant: 'destroyed' })
  })
}

function onUnbend(index: number) {
  const id = selectedConnector.value
  const c = id ? connectors.value.find((x) => x.id === id) : null
  if (!c) return
  const shown = lines.value.find((l) => l.id === c.id)?.stops.slice(1, -1) ?? []
  const pts = shown.map((q) => [Math.round(q.x), Math.round(q.y)] as [number, number])
  pts.splice(index, 1)
  void saveBends(c.id, pts)
  announce.value = 'Titik belok dihapus.'
}

function onRotateStart(card: Card, e: PointerEvent) {
  if (!canWrite.value) return
  const b = geomMap.value.get(card.id) ?? card
  gesture = { kind: 'rotate', id: card.id, c: boxCenter(b) }
  rotateDraft.value = { id: card.id, deg: (card.content as ShapeContent).rotation || 0 }
  send({ t: 'grab', ids: [card.id] })
  begin(e)
}

// Klik garis memilihnya; fokus pindah ke kanvas supaya Delete, Enter, dan Escape langsung berlaku.
function onConnectorSelect(id: string) {
  select([])
  selectedConnector.value = id
  canvas.value?.focus()
  announce.value =
    'Garis terpilih. Enter membuka gaya garis, Shift+F10 membuka menu urutan, Delete menghapus.'
}

function onConnectorKey(e: KeyboardEvent): boolean {
  const id = selectedConnector.value
  if (!id) return false
  if (e.key === 'Escape') selectedConnector.value = null
  else if (e.key === 'Enter') connectorIds.value = [id]
  else if ((e.key === 'Delete' || e.key === 'Backspace') && canWrite.value) {
    void onConnectorRemove(id)
    selectedConnector.value = null
  } else return false
  e.preventDefault()
  return true
}

// ---------------------------------------------------------------------------------------------------------------
// Garis penghubung (W3)

const connectorIds = ref<string[] | null>(null)
const dialogConnectors = computed(() =>
  (connectorIds.value ?? []).flatMap((id) => connectors.value.find((c) => c.id === id) ?? []),
)
const liveConnectors = computed(() =>
  connectors.value.filter((c) => (!c.from || byId.value.has(c.from)) && (!c.to || byId.value.has(c.to))),
)
const visibleConnectors = computed(() => {
  const hidden = mind.value.hidden
  return hidden.size
    ? liveConnectors.value.filter((c) => !(c.from && hidden.has(c.from)) && !(c.to && hidden.has(c.to)))
    : liveConnectors.value
})

// ---------------------------------------------------------------------------------------------------------------
// Mind map (revisi 57c): pohon dari garis antar bentuk mind map (utils/wbMindmap.ts), cabang terlipat disembunyikan,
// Tab menambah anak, Enter menambah cabang sejajar, F2 mengedit, Delete menghapus cabang (tanya bila punya anak).
// Tata letak otomatis kiri dan kanan topik pusat sesudah tambah, hapus, lipat, dan buka; satu langkah undo bersama.
const mind = computed(() => {
  const nodes: MindNode[] = []
  for (const c of shownCards.value) {
    const sc = c.kind === 'shape' ? (c.content as ShapeContent) : null
    if (sc && isMindmap(sc.shape))
      nodes.push({
        id: c.id,
        x: c.x,
        y: c.y,
        w: c.w,
        h: c.h,
        central: sc.shape === 'mm_central',
        folded: !!sc.folded,
      })
  }
  const ids = new Set(nodes.map((n) => n.id))
  const links = liveConnectors.value.flatMap((c) =>
    c.from && c.to && ids.has(c.from) && ids.has(c.to) ? [{ from: c.from, to: c.to }] : [],
  )
  const tree = mindTree(nodes, links)
  return { nodes, tree, hidden: hiddenByFold(nodes, tree), byId: new Map(nodes.map((n) => [n.id, n])) }
})
const mindKidsOf = (id: string) => mind.value.tree.children.get(id)?.length ?? 0
const mindSideOf = (id: string) =>
  mind.value.byId.has(id) ? sideOf(mind.value.tree, mind.value.byId, id) : 'right'
// Tombol lipat di titik keluar garis anak (tengah sisi luar) untuk cabang beranak yang terlihat. Saat cabang terpilih
// atau diedit tempat itu milik pegangan port dan ubah ukuran, dan saat cabang di layar lebih pendek dari 44 px tombol
// akan menutupi cabangnya; di kedua keadaan itu lipat lewat menu klik kanan.
const mindFolds = computed(() => {
  if (!canWrite.value) return []
  const s = 44 / zoom.value
  return rendered.value.flatMap((c) => {
    const kids = mind.value.byId.has(c.id) ? mindKidsOf(c.id) : 0
    if (!kids || editingId.value === c.id || c.h * zoom.value < 44) return []
    const sc = c.content as ShapeContent
    // Revisi 76 D9: tombol lipat hanya tampil saat node dipilih (juga di ponsel, tanpa hover); "+n" cabang terlipat
    // tetap terlihat karena itu keadaan. Saat terpilih tombolnya digeser keluar dari pegangan port di tepi node.
    const sel = selected.value.has(c.id)
    if (!sc.folded && !sel) return []
    // Pegangan port berpusat PORT_OFFSET dari tepi dengan area sentuh 22 px; tombol 44 px diletakkan sesudahnya.
    const out = sel ? (PORT_OFFSET + 22 + 26) / zoom.value : 0
    const x = mindSideOf(c.id) === 'left' ? c.x - out : c.x + c.w + out
    return [
      {
        id: c.id,
        kids,
        folded: !!sc.folded,
        label: sc.text || 'tanpa teks',
        style: {
          left: `${x - s / 2}px`,
          top: `${c.y + c.h / 2 - s / 2}px`,
          width: `${s}px`,
          height: `${s}px`,
        },
      },
    ]
  })
})
// Petunjuk pintasan saat satu bentuk mind map terpilih dan bisa ditulis (revisi 57d).
const mindHint = computed(
  () =>
    canWrite.value &&
    !editingId.value &&
    selected.value.size === 1 &&
    isMindCard(byId.value.get([...selected.value][0]!)),
)
const isMindCard = (c: Card | undefined) =>
  c?.kind === 'shape' && isMindmap((c.content as ShapeContent).shape)
function relayoutMind(anyId: string) {
  const { nodes, tree } = mind.value
  const rootId = tree.root.get(anyId)
  if (!rootId) return
  const locked = new Set(nodes.filter((n) => byId.value.get(n.id)?.locked).map((n) => n.id))
  const changes: { id: string; after: Geo }[] = []
  for (const [id, p] of layoutMind(nodes, tree, rootId, locked)) {
    const c = byId.value.get(id)
    if (c && (c.x !== p.x || c.y !== p.y)) changes.push({ id, after: { x: p.x, y: p.y } })
  }
  if (changes.length) applyLayout(changes)
}
async function addMind(node: Card, kind: 'child' | 'sibling') {
  if (!canWrite.value) return
  const { tree, nodes } = mind.value
  const up = tree.parent.get(node.id)
  const parentId = kind === 'child' || !up ? node.id : up
  const parent = byId.value.get(parentId)
  if (!parent) return
  const pc = parent.content as ShapeContent
  // Cabang sejajar meniru gaya cabang itu; anak topik pusat memakai gaya cabang bawaan.
  const src = (kind === 'sibling' && up ? node : parent).content as ShapeContent
  const base = newShapeContent('mm_topic')
  const content: ShapeContent =
    src.shape === 'mm_topic'
      ? {
          ...base,
          fill: src.fill,
          stroke: src.stroke,
          stroke_width: src.stroke_width,
          stroke_style: src.stroke_style,
          font_size: src.font_size,
          text: '',
        }
      : { ...base, text: '' }
  const side = kind === 'sibling' && up ? mindSideOf(node.id) : newChildSide(tree, nodes, parentId)
  const kids = tree.children.get(parentId) ?? []
  // Letak awal menentukan urutan di antara saudaranya (diurutkan menurut y): tepat sesudah cabang ini, atau paling
  // bawah untuk anak baru. Tata letak sesudahnya memindahkan ke tempat akhirnya.
  const after = kind === 'sibling' && up ? node : kids.length ? byId.value.get(kids.at(-1)!) : null
  const w = 160
  const h = 60
  const x = side === 'right' ? parent.x + parent.w + GAP_X : parent.x - GAP_X - w
  const y = after ? after.y + 0.5 : parent.y
  let made: string | null = null
  await asOneStepAsync(async () => {
    if (pc.folded) recordContent(parentId, { ...pc, folded: false })
    const res = await saving(() =>
      createCard(bid.value, { id: newId(), kind: 'shape', x, y, w, h, color: '', content }),
    ).catch(() => undefined)
    if (!res) return
    upsert([res.card])
    record({ kind: 'create', ids: [res.card.id] })
    made = res.card.id
    const line = await saving(() =>
      createConnector(bid.value, {
        from: parentId,
        to: res.card.id,
        style: { start: 'none', end: 'none', line: 'solid', color: '' },
        geometry: { from: { port: 'auto' }, to: { port: 'auto' }, route: 'curved', points: [] },
      }),
    ).catch(() => undefined)
    if (line) {
      upsertConnectors([line.connector])
      record({ kind: 'connectors', ids: [line.connector.id], batches: [] })
    }
    relayoutMind(parentId)
  })
  if (!made) return
  select([made])
  announce.value = kind === 'child' ? 'Cabang anak ditambahkan.' : 'Cabang sejajar ditambahkan.'
  startEdit(made)
}
const mindConfirm = ref<{ id: string; count: number; label: string } | null>(null)
async function deleteMind(node: Card, confirmed = false) {
  const tree = mind.value.tree
  const desc = descendants(tree, node.id)
  const ids = [node.id, ...desc].filter((id) => byId.value.has(id))
  const locked = ids.filter((id) => byId.value.get(id)?.locked).length
  if (locked) {
    lockedToast(locked)
    return
  }
  if (desc.length && !confirmed) {
    mindConfirm.value = {
      id: node.id,
      count: desc.length,
      label: (node.content as ShapeContent).text || 'cabang ini',
    }
    return
  }
  const up = tree.parent.get(node.id)
  await asOneStepAsync(async () => {
    const res = await deleteIds(ids).catch(() => undefined)
    if (!res) return
    removeLocal(ids)
    record({ kind: 'delete', ids, batch: res.batch })
    if (up) relayoutMind(up)
  })
  if (up) select([up])
  announce.value = desc.length ? `Cabang dan ${desc.length} cabang di bawahnya dihapus.` : 'Cabang dihapus.'
}
function toggleFold(id: string) {
  const c = byId.value.get(id)
  if (!c || !canWrite.value) return
  const sc = c.content as ShapeContent
  const folded = !sc.folded
  asOneStep(() => {
    recordContent(id, { ...sc, folded })
    relayoutMind(id)
  })
  announce.value = folded ? `Cabang dilipat, ${mindKidsOf(id)} anak disembunyikan.` : 'Cabang dibuka.'
}
// Pintasan mind map: hanya saat satu bentuk mind map terpilih dan fokus di kanvas atau kartunya (bukan di tombol atau
// isian di dalamnya). Escape melepas pilihan, jadi Tab kembali berpindah keluar kanvas.
function onMindKey(e: KeyboardEvent): boolean {
  if (!canWrite.value || selected.value.size !== 1 || e.ctrlKey || e.metaKey || e.altKey) return false
  if ((e.target as HTMLElement).closest('button, [role="slider"]')) return false
  const node = byId.value.get([...selected.value][0]!)
  if (!isMindCard(node) || !node) return false
  if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault()
    void addMind(node, 'child')
    return true
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    void addMind(node, 'sibling')
    return true
  }
  if (e.key === 'F2') {
    e.preventDefault()
    startEdit(node.id)
    return true
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault()
    void deleteMind(node)
    return true
  }
  return false
}
function connectorsOf(id: string) {
  return visibleConnectors.value.filter((c) => c.from === id || c.to === id)
}
function cardName(id: string) {
  const c = byId.value.get(id)
  return c ? cardLabel(c) : 'kartu'
}

// Hubungkan kartu terpilih berurutan sesuai urutan pilih (revisi 50): 1 ke 2, 2 ke 3, dan seterusnya. Satu langkah
// undo untuk semua garis baru.
async function connectInOrder() {
  const ids = [...selected.value]
  const made: string[] = []
  for (let i = 0; i + 1 < ids.length; i++) {
    const id = await connectPair(ids[i]!, ids[i + 1]!)
    if (id) made.push(id)
  }
  if (made.length) {
    record({ kind: 'connectors', ids: made, batches: [] })
    announce.value =
      made.length === 1 ? 'Garis ditambahkan.' : `${made.length} garis ditambahkan sesuai urutan pilih.`
  }
  // Dua kartu, satu garis: dialog Garis langsung terbuka untuk label dan gaya, seperti sejak W3.
  if (ids.length === 2 && made.length === 1) connectorIds.value = made
}

async function connectPair(from: string, to: string): Promise<string | null> {
  try {
    // Bentuk dan kartu orang (bagan organisasi) memakai garis siku dengan panah; lifeline memakai pesan sequence.
    const shape = [from, to].some((id) => ['shape', 'person'].includes(byId.value.get(id)?.kind ?? ''))
    const message = isLifeline(shapeKinds.value.get(from)) && isLifeline(shapeKinds.value.get(to))
    const mind = isMindmap(shapeKinds.value.get(from)) || isMindmap(shapeKinds.value.get(to))
    const res = await saving(() =>
      createConnector(bid.value, {
        from,
        to,
        ...(mind && !message
          ? {
              style: { start: 'none', end: 'none', line: 'solid', color: '' },
              geometry: { from: { port: 'auto' }, to: { port: 'auto' }, route: 'curved', points: [] },
            }
          : {}),
        ...(mind && !message
          ? {}
          : message
            ? {
                style: { start: 'none', end: 'arrow', line: 'solid', color: '' },
                geometry: {
                  from: { port: 'auto' },
                  to: { port: 'auto' },
                  route: 'message',
                  points: [[0, MESSAGE_DEFAULT_Y]],
                },
              }
            : shape
              ? {
                  style: { start: 'none', end: 'arrow', line: 'solid', color: '' },
                  geometry: { from: { port: 'auto' }, to: { port: 'auto' }, route: 'orthogonal', points: [] },
                }
              : {}),
      }),
    )
    if (!res) return null
    upsertConnectors([res.connector])
    return res.connector.id
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
    return null
  }
}

// Setiap perubahan garis satu langkah undo (revisi 55): satu seret titik belok, satu isian label, satu pilihan gaya
// atau preset. Sesudah dicatat dari jawaban server, supaya undo membandingkan nilai yang sama dengan yang tersiar.
async function onConnectorUpdate(id: string, patch: ConnectorUpdate, track = true) {
  const before = connectors.value.find((c) => c.id === id)
  try {
    const res = await saving(() => updateConnector(bid.value, id, patch))
    if (!res) return
    upsertConnectors([res.connector])
    const keys = Object.keys(patch)
    if (track && before && LINE_FIELDS.some((k) => keys.includes(k)))
      record({ kind: 'line', id, before: lineSnap(before, keys), after: lineSnap(res.connector, keys) })
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

async function onConnectorRemove(id: string, track = true) {
  const gone = connectors.value.find((c) => c.id === id)
  try {
    const res = await saving(() => deleteConnector(bid.value, id))
    if (!res) return
    if (track && gone)
      record({ kind: 'linesGone', ids: [id], batches: [res.batch], ends: [gone.from, gone.to] })
    removeConnectors([id])
    connectorIds.value = (connectorIds.value ?? []).filter((x) => x !== id)
    if (connectorIds.value.length === 0) connectorIds.value = null
    showToast('Garis dipindah ke Tempat sampah.', res.batch)
  } catch {
    // Pesan galat sudah tampil di penanda simpan.
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Pindah ke papan lain (W3): dari dialog, atau dengan melepas kartu di atas kartu papan.

const moveOpen = ref(false)
const moveBusy = ref(false)
const moveError = ref('')
const movingRefs = computed(() => [...selected.value].flatMap((id) => byId.value.get(id)?.ref?.id ?? []))

// Isi kolom ikut kolomnya di server, jadi hanya kartu teratas yang dikirim.
function topLevel(ids: string[]) {
  const set = new Set(ids)
  return ids.filter((id) => {
    const col = byId.value.get(id)?.column_id
    return !col || !set.has(col)
  })
}

async function moveTo(ids: string[], to: string, title: string) {
  const list = topLevel(ids)
  if (!list.length) return false
  // Kartu terkunci tidak boleh pindah papan (keputusan Manajer, revisi 51); server juga menolaknya.
  const locked = ids.filter((id) => byId.value.get(id)?.locked).length
  if (locked) {
    moveOpen.value = false
    showToast(`${locked} kartu terkunci. Buka kunci dulu (${keyLabel('lock')}), lalu pindahkan lagi.`)
    return false
  }
  moveBusy.value = true
  moveError.value = ''
  try {
    const res = await moveCards(bid.value, list, to)
    removeLocal(res.moved.moved)
    removeConnectors(res.moved.connectors_gone)
    moveOpen.value = false
    showToast(`${res.moved.moved.length} kartu dipindah ke papan ${title}.`, undefined, to)
    return true
  } catch (e) {
    moveError.value = e instanceof ApiError ? e.message : 'Kartu gagal dipindah. Periksa koneksi.'
    if (!moveOpen.value) showToast(moveError.value)
    return false
  } finally {
    moveBusy.value = false
  }
}

function moveFromDialog(to: string) {
  moveTo([...selected.value], to, 'tujuan')
}

// ---------------------------------------------------------------------------------------------------------------
// Komentar (W3)

const commentsFor = ref<string | null>(null)
const commentFocus = ref('')
const commentsReload = ref(0)
const commentsCard = computed(() => (commentsFor.value ? (byId.value.get(commentsFor.value) ?? null) : null))

const sheetOpen = ref(false)
const trashOpen = ref(false)

function openTrash() {
  sheetOpen.value = false
  trashOpen.value = true
}

function onRestored(boardId: string) {
  if (boardId === board.value?.id) load(true)
  else
    router.push(
      boardId === crumbs.value[0]?.id
        ? { name: 'whiteboard' }
        : { name: 'whiteboard-board', params: { id: boardId } },
    )
  showToast('Isi Tempat sampah dipulihkan.')
}

function goParent() {
  boardGone.value = null
  const p = parentCrumb.value
  router.push(p ? crumbLink(crumbs.value.length - 2) : { name: 'whiteboard' })
}

// ---------------------------------------------------------------------------------------------------------------
// Gestur: seret kartu, ubah ukuran, geser kanvas, kotak seleksi, pinch

type Gesture =
  | {
      kind: 'move'
      startX: number
      startY: number
      ids: string[]
      started: boolean
      anchor: string
      touchTap: boolean
      cancelled: boolean
    }
  | {
      kind: 'resize'
      startX: number
      startY: number
      id: string
      cancelled: boolean
      handle: Handle
      rot: number
      start: Rect
    }
  | { kind: 'rotate'; id: string; c: Pt }
  | { kind: 'connect'; card: string; port: Port }
  | { kind: 'bend'; id: string; index: number }
  | { kind: 'pan'; startX: number; startY: number; view: Viewport; tapCard: string | null }
  | { kind: 'box'; startX: number; startY: number; additive: boolean; base: Set<string> }
  | { kind: 'pinch' }

let gesture: Gesture | null = null
const touches = new Map<number, { x: number; y: number }>()
let pinchStart: { dist: number; mid: { x: number; y: number }; view: Viewport } | null = null
const dragOffset = ref({ dx: 0, dy: 0 })
// Revisi 80 O3: kartu yang diseret membaca offset ini sendiri, jadi halaman tidak me-render ulang 500 kartu di
// setiap gerakan seret.
provide(DRAG_OFFSET, dragOffset)
// dx dan dy dipakai pegangan kiri dan atas (W5), yang menggeser kartu sambil mengubah ukurannya.
const resizeDelta = ref({ dx: 0, dy: 0, dw: 0, dh: 0 })
const box = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const gestureResizeId = ref<string | null>(null)
const spaceHeld = ref(false)
const panMode = ref(false)
let lastMoveSent = 0

function local(e: PointerEvent) {
  const r = canvas.value!.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function trackTouch(e: PointerEvent) {
  if (e.pointerType !== 'touch') return false
  touches.set(e.pointerId, local(e))
  if (touches.size === 2) {
    const [a, b] = [...touches.values()]
    pinchStart = {
      dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1,
      mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 },
      view: { ...view.value },
    }
    gesture = { kind: 'pinch' }
    dragOffset.value = { dx: 0, dy: 0 }
    return true
  }
  return false
}

function begin(e: PointerEvent) {
  // Capture menjaga gerakan tetap terbaca saat penunjuk keluar kanvas. Pointer yang sudah lepas (atau sintetis)
  // membuat setPointerCapture melempar; listener di window tetap jalan tanpanya.
  try {
    canvas.value?.setPointerCapture(e.pointerId)
  } catch {
    // Lihat komentar di atas.
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

function onCanvasDown(e: PointerEvent) {
  if (e.target !== canvas.value && !(e.target as HTMLElement).classList.contains('wb-world')) return
  selectedConnector.value = null
  // Klik di area kosong keluar dari grup yang sedang dimasuki.
  groupScope.value = []
  if (e.pointerType === 'touch') startPress(e, null)
  if (editingId.value) stopEdit()
  // Fokus ke kanvas supaya pintasan keyboard langsung berlaku setelah klik di area kosong.
  canvas.value?.focus({ preventScroll: true })
  if (trackTouch(e)) return
  const p = local(e)
  if (e.pointerType === 'touch' || e.button === 1 || spaceHeld.value || panMode.value) {
    gesture = { kind: 'pan', startX: p.x, startY: p.y, view: { ...view.value }, tapCard: null }
  } else if (e.button === 0) {
    const additive = e.shiftKey
    gesture = {
      kind: 'box',
      startX: p.x,
      startY: p.y,
      additive,
      base: additive ? new Set(selected.value) : new Set(),
    }
    if (!additive) select([])
  } else {
    return
  }
  begin(e)
}

function onCardGrab(card: Card, e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  if (editingId.value && editingId.value !== card.id) stopEdit()
  // Revisi 76: kartu yang sedang diedit diseret dari tepinya. Ketikan disimpan dulu, mode edit tetap terbuka.
  if (editingId.value === card.id) flushNotes()
  focusedId.value = card.id
  if (e.pointerType === 'touch') startPress(e, card.id)
  if (trackTouch(e)) return
  const p = local(e)
  // Sentuhan pada kartu yang belum terpilih menggeser kanvas, supaya papan penuh kartu tetap bisa digeser di
  // ponsel. Ketukan tanpa gerak memilih kartu (kartu papan langsung dibuka); ketukan pada kartu terpilih membukanya.
  if (e.pointerType === 'touch' && !selected.value.has(card.id)) {
    gesture = { kind: 'pan', startX: p.x, startY: p.y, view: { ...view.value }, tapCard: card.id }
    begin(e)
    return
  }
  // Klik memilih seluruh grup (atau satu tingkat di bawah grup yang sedang dimasuki); Shift menambah atau melepas
  // seluruh unit itu.
  const unit = unitIds(card.id)
  if (e.shiftKey) {
    const next = new Set(selected.value)
    const has = next.has(card.id)
    for (const id of unit) {
      if (has) next.delete(id)
      else next.add(id)
    }
    selected.value = next
    return
  }
  if (!selected.value.has(card.id)) select(unit)
  gesture = {
    kind: 'move',
    startX: p.x,
    startY: p.y,
    ids: canWrite.value ? [...selected.value] : [],
    started: false,
    anchor: card.id,
    touchTap: e.pointerType === 'touch',
    cancelled: false,
  }
  begin(e)
}

function onResizeStart(card: Card, e: PointerEvent, handle: Handle = 'se') {
  if (!canWrite.value) return
  const p = local(e)
  const start = shownById.value.get(card.id) ?? card
  gesture = {
    kind: 'resize',
    startX: p.x,
    startY: p.y,
    id: card.id,
    cancelled: false,
    handle,
    rot: card.kind === 'shape' ? (card.content as ShapeContent).rotation || 0 : 0,
    start: { x: start.x, y: start.y, w: start.w, h: start.h },
  }
  gestureResizeId.value = card.id
  send({ t: 'grab', ids: [card.id] })
  begin(e)
}

// Jawaban grab: kartu yang sedang dipegang orang lain dikeluarkan dari seret; bila kartu yang dipegang sendiri
// ditolak, seret dibatalkan dan kartu kembali ke tempatnya.
function onGrabResult(granted: string[], denied: { id: string; user: Who }[]) {
  const g = gesture
  if (!denied?.length) return
  const deniedIds = new Set(denied.map((d) => d.id))
  const who = denied[0]!.user.name
  if (g?.kind === 'move') {
    if (deniedIds.has(g.anchor) || granted.length === 0) {
      g.cancelled = true
      g.ids = []
      dragOffset.value = { dx: 0, dy: 0 }
    } else g.ids = g.ids.filter((id) => !deniedIds.has(id))
  } else if (g?.kind === 'resize' && deniedIds.has(g.id)) {
    g.cancelled = true
    resizeDelta.value = { dx: 0, dy: 0, dw: 0, dh: 0 }
  } else if (g?.kind === 'rotate' && deniedIds.has(g.id)) {
    gesture = null
    rotateDraft.value = null
  }
  // Seret yang dibatalkan melepas kartu lain yang sempat diberikan.
  if (g?.kind === 'move' && g.cancelled && granted.length) send({ t: 'release', ids: granted })
  showToast(`${who} sedang memindahkan kartu ini.`)
}

function sendMoves(force = false) {
  const now = performance.now()
  if (!force && now - lastMoveSent < 40) return
  lastMoveSent = now
  const g = gesture
  if (g?.kind === 'move' && !g.cancelled) {
    const { dx, dy } = dragOffset.value
    const moves = g.ids.flatMap((id) => {
      const c = shownById.value.get(id)
      return c ? [{ id, x: c.x + dx, y: c.y + dy, w: c.w, h: c.h }] : []
    })
    if (moves.length) send({ t: 'move', moves })
  } else if (g?.kind === 'resize' && !g.cancelled) {
    const c = byId.value.get(g.id)
    if (c)
      send({
        t: 'move',
        moves: [
          {
            id: c.id,
            x: c.x + resizeDelta.value.dx,
            y: c.y + resizeDelta.value.dy,
            w: c.w + resizeDelta.value.dw,
            h: c.h + resizeDelta.value.dh,
          },
        ],
      })
  }
}

function onMove(e: PointerEvent) {
  if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 8) cancelPress()
  if (!gesture || !canvas.value) return
  const p = local(e)
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) touches.set(e.pointerId, p)
  const z = view.value.zoom
  switch (gesture.kind) {
    case 'pinch': {
      if (!pinchStart || touches.size < 2) return
      const [a, b] = [...touches.values()]
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }
      const zoom = clamp((pinchStart.view.zoom * dist) / pinchStart.dist, MIN_ZOOM, MAX_ZOOM)
      const w = toWorld(pinchStart.view, pinchStart.mid.x, pinchStart.mid.y)
      view.value = { zoom, x: mid.x - w.x * zoom, y: mid.y - w.y * zoom }
      return
    }
    case 'pan':
      view.value = {
        ...gesture.view,
        x: gesture.view.x + p.x - gesture.startX,
        y: gesture.view.y + p.y - gesture.startY,
      }
      return
    case 'box': {
      const x = Math.min(p.x, gesture.startX)
      const y = Math.min(p.y, gesture.startY)
      box.value = { x, y, w: Math.abs(p.x - gesture.startX), h: Math.abs(p.y - gesture.startY) }
      const a = toWorld(view.value, x, y)
      const rect = { x: a.x, y: a.y, w: box.value.w / z, h: box.value.h / z }
      const hit = shownCards.value.filter((c) => intersects(rect, c)).map((c) => c.id)
      selected.value = new Set([...gesture.base, ...expand(hit, cards.value, groupScope.value)])
      return
    }
    case 'move': {
      if (gesture.cancelled) return
      if (!gesture.started && Math.hypot(p.x - gesture.startX, p.y - gesture.startY) < 4) return
      if (!gesture.started) {
        gesture.started = true
        // Wadah membawa anggotanya; anggota terkunci membatalkan seret utuh, sama dengan grup.
        const carry = containerCarry(gesture.ids)
        if (carry.length) {
          gesture.ids = [...gesture.ids, ...carry]
          carried.value = new Set(carry)
        }
        // Kartu terkunci tidak bisa digeser; seret yang memuatnya dibatalkan utuh supaya grup tidak terpecah.
        const locked = gesture.ids.filter((id) => byId.value.get(id)?.locked).length
        if (locked) {
          gesture.cancelled = true
          gesture.ids = []
          carried.value = new Set()
          lockedToast(locked)
          return
        }
        // Grup dan isi wadah bergerak utuh: grab semua atau tidak sama sekali (server menolak bila satu anggota
        // dipegang orang lain).
        const all = !!carry.length || gesture.ids.some((id) => byId.value.get(id)?.group_ids?.length)
        if (gesture.ids.length) send({ t: 'grab', ids: gesture.ids, all })
      }
      if (gesture.ids.length === 0) return
      const dx = (p.x - gesture.startX) / z
      const dy = (p.y - gesture.startY) / z
      // Revisi 76: selama diseret kartu mengikuti penunjuk tanpa lompatan grid; snap dipasang saat dilepas (onUp).
      // Panduan sejajar menarik dalam 6 px layar hanya bila snap menyala; panduan jarak hanya ditampilkan.
      lifting.value = true
      const a = shownById.value.get(gesture.anchor)
      const moving = new Set(gesture.ids)
      const g = a
        ? dragGuides(
            { x: a.x + dx, y: a.y + dy, w: a.w, h: a.h },
            rendered.value.filter((k) => k.kind !== 'drawing' && !moving.has(k.id) && !dragged(k)),
            6 / z,
            snapOn.value,
            96,
          )
        : null
      guides.value = g
      dragOffset.value = { dx: dx + (g?.dx ?? 0), dy: dy + (g?.dy ?? 0) }
      sendMoves()
      return
    }
    case 'resize': {
      if (gesture.cancelled) return
      const card = byId.value.get(gesture.id)
      if (!card) return
      if (gesture.handle === 'se' && card.kind !== 'shape') {
        const w = clamp(snap(card.w + (p.x - gesture.startX) / z, snapOn.value), MIN_SIZE, MAX_SIZE)
        const h = clamp(snap(card.h + (p.y - gesture.startY) / z, snapOn.value), MIN_SIZE, MAX_SIZE)
        resizeDelta.value = { dx: 0, dy: 0, dw: w - card.w, dh: h - card.h }
      } else {
        const s0 = gesture.start
        const d = { x: (p.x - gesture.startX) / z, y: (p.y - gesture.startY) / z }
        let r = resizeBox(s0, gesture.rot, gesture.handle, d, e.shiftKey, MIN_SIZE, MAX_SIZE)
        // Snap grid hanya untuk bentuk tegak: tepi yang bergerak ditarik ke grid, tepi seberangnya diam.
        if (gridOn.value && !gesture.rot && !e.shiftKey) {
          const right = s0.x + s0.w
          const bottom = s0.y + s0.h
          const x = gesture.handle.includes('w') ? snap(r.x, true) : r.x
          const y = gesture.handle.includes('n') ? snap(r.y, true) : r.y
          const w = gesture.handle.includes('w')
            ? right - x
            : gesture.handle.includes('e')
              ? snap(r.x + r.w, true) - x
              : r.w
          const h = gesture.handle.includes('n')
            ? bottom - y
            : gesture.handle.includes('s')
              ? snap(r.y + r.h, true) - y
              : r.h
          if (w >= MIN_SIZE && h >= MIN_SIZE) r = { x, y, w, h }
        }
        resizeDelta.value = { dx: r.x - s0.x, dy: r.y - s0.y, dw: r.w - s0.w, dh: r.h - s0.h }
      }
      sendMoves()
      return
    }
    case 'rotate': {
      rotateDraft.value = {
        id: gesture.id,
        deg: angleFrom(gesture.c, toWorld(view.value, p.x, p.y), e.shiftKey),
      }
      return
    }
    case 'connect': {
      if (connectDraft.value)
        connectDraft.value = { ...connectDraft.value, at: toWorld(view.value, p.x, p.y) }
      return
    }
    case 'bend': {
      const b = bendDraft.value
      if (!b) return
      let w = toWorld(view.value, p.x, p.y)
      const pts = [...b.points]
      // Shift mengunci sudut ruas dari titik sebelumnya ke kelipatan 45 derajat.
      const before = pts[gesture.index - 1]
      const prev = before ? { x: before[0], y: before[1] } : lines.value.find((l) => l.id === b.id)?.start
      if (e.shiftKey && prev) w = snap45(prev, w)
      pts[gesture.index] = e.shiftKey
        ? [Math.round(w.x), Math.round(w.y)]
        : [Math.round(snap(w.x, snapOn.value)), Math.round(snap(w.y, snapOn.value))]
      bendDraft.value = { id: b.id, points: pts }
      return
    }
  }
}

function onUp(e: PointerEvent) {
  cancelPress()
  touches.delete(e.pointerId)
  const g = gesture
  if (g?.kind === 'pinch' && touches.size > 0) return
  gesture = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', onUp)
  box.value = null
  if (!g) return
  // Revisi 76: dobel ketuk di area kosong membuat teks bebas, padanan klik dua kali.
  if (g.kind === 'pan' && !g.tapCard && e.pointerType === 'touch') {
    const p = local(e)
    if (Math.hypot(p.x - g.startX, p.y - g.startY) >= 8) return
    const now = performance.now()
    const double = emptyTap && now - emptyTap.at < 350 && Math.hypot(p.x - emptyTap.x, p.y - emptyTap.y) < 24
    emptyTap = double ? null : { x: p.x, y: p.y, at: now }
    if (double) addFreeText(e.clientX, e.clientY)
    return
  }
  if (g.kind === 'pan' && g.tapCard) {
    const p = local(e)
    if (Math.hypot(p.x - g.startX, p.y - g.startY) >= 8) return
    // Ketukan pertama hanya memilih (juga kartu papan); dobel ketuk membuka editor atau papannya.
    select([g.tapCard])
    tapSelectAt = performance.now()
    lastTap = { id: g.tapCard, at: performance.now() }
    return
  }
  if (g.kind === 'move') {
    lifting.value = false
    // Snap memakai kartu yang dipegang sebagai jangkar; kartu lain ikut dengan jarak yang sama. Sumbu yang sudah
    // ditarik panduan sejajar tidak di-snap ke grid lagi, supaya tetap sejajar.
    const raw = dragOffset.value
    const pulled = guides.value
    guides.value = null
    const anchor = shownById.value.get(g.anchor)
    const dx = anchor && !pulled?.pulledX ? snap(anchor.x + raw.dx, snapOn.value) - anchor.x : raw.dx
    const dy = anchor && !pulled?.pulledY ? snap(anchor.y + raw.dy, snapOn.value) - anchor.y : raw.dy
    dragOffset.value = { dx: 0, dy: 0 }
    if (!g.started) {
      // Klik sekali hanya memilih. Dobel klik ditangani event dblclick di kartu; dobel ketuk di layar sentuh di sini.
      const card = byId.value.get(g.anchor)
      if (g.touchTap) {
        const double = lastTap?.id === g.anchor && performance.now() - lastTap.at < 350
        lastTap = double ? null : { id: g.anchor, at: performance.now() }
        if (double && card?.kind === 'board') openBoard(card)
        else if (double && card?.kind === 'note' && phone.value && view.value.zoom < 1) readCard.value = card
        else if (double && card && editingId.value !== card.id && !enterGroup(card))
          startEdit(g.anchor, caretHint(e.clientX, e.clientY, e.target))
      }
      return
    }
    if (g.ids.length) send({ t: 'release', ids: g.ids })
    const wasCarried = carried.value
    carried.value = new Set()
    if (g.cancelled || (dx === 0 && dy === 0)) return
    const dropAt = toWorld(view.value, local(e).x, local(e).y)
    const lone = g.ids.length === 1 ? byId.value.get(g.ids[0]!) : undefined
    const frame = lone?.kind === 'image' && lone.file && canWrite.value ? frameAt(dropAt, lone.id) : null
    if (frame && lone) {
      void fillFrameFromCard(frame.id, lone)
      return
    }
    if (dropOn(g.ids, dropAt, dx, dy)) return
    const changes: { id: string; after: Geo }[] = g.ids.flatMap((id) => {
      const c = shownById.value.get(id)
      // Teks bebas yang belum disimpan hanya ada di layar, jadi letaknya cukup diubah lokal.
      if (c && ghosts.has(id)) {
        patchLocal(id, { x: c.x + dx, y: c.y + dy })
        return []
      }
      return c
        ? [
            {
              id,
              after: {
                x: clamp(c.x + dx, -COORD_LIMIT, COORD_LIMIT),
                y: clamp(c.y + dy, -COORD_LIMIT, COORD_LIMIT),
              },
            },
          ]
        : []
    })
    if (!changes.length) return
    snapActivations(changes, new Set(g.ids), wasCarried)
    raiseIntoContainers(changes, new Set(g.ids), wasCarried)
    const attached = canWrite.value ? attachBoundary(changes, new Set(g.ids)) : null
    announce.value = attached
      ? attached.attach
        ? 'Event menempel di tepi task.'
        : 'Event dilepas dari task.'
      : `${changes.length} kartu dipindah.`
    // Letak dan tempel event batas satu langkah undo.
    asOneStep(() => {
      applyLayout(changes)
      anchorBends(new Set(g.ids), dx, dy)
      if (attached) recordContent(changes[0]!.id, attached)
    })
  }
  if (g.kind === 'resize') {
    const { dx, dy, dw, dh } = resizeDelta.value
    resizeDelta.value = { dx: 0, dy: 0, dw: 0, dh: 0 }
    gestureResizeId.value = null
    send({ t: 'release', ids: [g.id] })
    const c = byId.value.get(g.id)
    if (g.cancelled || !c || (dx === 0 && dy === 0 && dw === 0 && dh === 0)) return
    // Kelas UML: lebar baru mengubah bungkus baris, jadi tingginya diukur ulang pada lebar itu (revisi 57d2).
    const nw = Math.round(c.w + dw)
    const fh = isClassCard(c) ? classHeight(c.id, nw) : null
    let after: Geo =
      dx || dy
        ? { x: Math.round(c.x + dx), y: Math.round(c.y + dy), w: nw, h: Math.round(c.h + dh) }
        : { w: c.w + dw, h: c.h + dh }
    if (fh) after = { ...after, ...anchoredHeight({ ...c, ...after } as Card, fh) }
    const box = { x: after.x ?? c.x, y: after.y ?? c.y, w: after.w ?? c.w, h: after.h ?? c.h }
    // Revisi 57d4: event batas pindah sepanjang sisinya bersama ukuran task, satu langkah undo.
    applyLayout([{ id: g.id, after }, ...boundaryFollow(g.id, box)])
  }
  if (g.kind === 'rotate') {
    send({ t: 'release', ids: [g.id] })
    const r = rotateDraft.value
    const c = byId.value.get(g.id)
    if (r && c && c.kind === 'shape' && r.deg !== (c.content as ShapeContent).rotation) {
      onContent(c.id, { ...(c.content as ShapeContent), rotation: r.deg })
      announce.value = `Bentuk diputar ${r.deg} derajat.`
    }
    // Sudut sementara dilepas setelah isi lokal berubah, supaya bentuk tidak sempat kembali ke sudut lama.
    rotateDraft.value = null
  }
  if (g.kind === 'connect') void finishConnect(worldOf(e))
  if (g.kind === 'bend') {
    const b = bendDraft.value
    if (b) {
      void saveBends(b.id, b.points).finally(() => {
        if (bendDraft.value?.id === b.id) bendDraft.value = null
      })
      announce.value = 'Titik belok garis disimpan.'
    }
  }
}

// Lepas seret (W3): di atas kartu papan memindah kartu ke papan itu; di atas kolom memasukkan kartu ke kolom (atau
// mengubah urutannya); kartu yang keluar dari kolomnya ditaruh di titik lepas. Mengembalikan true bila ditangani.
function dropOn(ids: string[], at: { x: number; y: number }, dx: number, dy: number): boolean {
  const moving = new Set(ids)
  const hit = [...shownCards.value]
    .reverse()
    .find(
      (c) =>
        !moving.has(c.id) &&
        !(c.column_id && moving.has(c.column_id)) &&
        (c.kind === 'board' || c.kind === 'column') &&
        at.x >= c.x &&
        at.x <= c.x + c.w &&
        at.y >= c.y &&
        at.y <= c.y + c.h,
    )
  if (hit?.kind === 'board' && hit.ref) {
    moveTo(ids, hit.ref.id, hit.ref.title)
    return true
  }
  const list = ids.flatMap((id) => byId.value.get(id) ?? [])
  if (hit?.kind === 'column' && list.every((c) => c.kind !== 'column')) {
    const siblings = shownCards.value.filter((c) => c.column_id === hit.id && !moving.has(c.id))
    const base = columnOrderAt(siblings, at.y)
    sendGeometry(
      list.map((c, i) => ({ id: c.id, column_id: hit.id, col_order: base + i / (list.length + 1) })),
    )
    announce.value = `${list.length} kartu dimasukkan ke kolom.`
    return true
  }
  const leaving = list.filter((c) => c.column_id && !moving.has(c.column_id))
  if (!leaving.length) return false
  sendGeometry(
    list.map((c) => {
      const s = shownById.value.get(c.id) ?? c
      const p: CardPatch = {
        id: c.id,
        x: clamp(s.x + dx, -COORD_LIMIT, COORD_LIMIT),
        y: clamp(s.y + dy, -COORD_LIMIT, COORD_LIMIT),
      }
      if (c.column_id && !moving.has(c.column_id)) {
        p.column_id = ''
        p.w = s.w
      }
      return p
    }),
  )
  announce.value = `${leaving.length} kartu dikeluarkan dari kolom.`
  return true
}

// Ketukan yang memilih kartu memunculkan bar pilihan di bawah jari; event click dari ketukan yang sama lalu jatuh
// ke tombol bar yang baru muncul. Klik di bar diabaikan sebentar setelah ketukan pilih.
// Dobel klik membuka editor dengan kursor di posisi klik (kartu papan: membuka papannya). Ditangani di kanvas karena
// pointer capture saat klik mengalihkan dblclick ke elemen kanvas; kartu dicari dari titik klik. Area kosong membuat
// teks bebas (revisi 76), yang tidak tersimpan bila ditinggal kosong.
function onCanvasDblClick(e: MouseEvent) {
  if (penOn.value) return
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const id = el?.closest<HTMLElement>('[data-card]')?.dataset.card
  const card = id ? byId.value.get(id) : undefined
  if (!card && (el === canvas.value || el?.classList.contains('wb-world'))) {
    addFreeText(e.clientX, e.clientY)
    return
  }
  if (!card || editingId.value === card.id) return
  // Revisi 56: dobel klik label lane, syarat operand, atau pita nama pool mengganti namanya di tempat, bukan
  // membuka editor bentuk.
  // Pembatas lane yang muncul saat bentuk terpilih bisa menutupi label (syarat operand fragmen tepat di bawahnya), jadi
  // semua elemen di titik itu ditelusuri; seret tetap mengenai pembatas.
  const under = document
    .elementsFromPoint(e.clientX, e.clientY)
    .find(
      (x) =>
        x.closest(`[data-card="${card.id}"]`) &&
        x.closest('[data-lane-index], [data-lane-title], [data-address]'),
    )
  const lane = under?.closest<HTMLElement>('[data-lane-index]')?.dataset.laneIndex
  const title = under?.closest('[data-lane-title]')
  if (canWrite.value && under?.closest('[data-address]')) {
    laneEdit.value = { id: card.id, index: 'address', nonce: Date.now() }
    return
  }
  if (canWrite.value && (lane !== undefined || title)) {
    laneEdit.value = { id: card.id, index: lane !== undefined ? Number(lane) : 'title', nonce: Date.now() }
    return
  }
  if (card.kind === 'board') openBoard(card)
  else if (!enterGroup(card)) startEdit(card.id, caretHint(e.clientX, e.clientY, el))
}

let tapSelectAt = 0
let lastTap: { id: string; at: number } | null = null
let emptyTap: { x: number; y: number; at: number } | null = null
// Lembar baca (revisi 65 M4): di ponsel teks catatan pada zoom kecil hanya sekitar 8 px, jadi ketuk dua kali membuka
// isinya dalam teks 16 px. Ubah dari lembar memperbesar kanvas ke 100 persen di kartu itu dulu.
const readCard = ref<Card | null>(null)
function editRead() {
  const card = readCard.value
  readCard.value = null
  if (!card) return
  view.value = { ...view.value, zoom: 1 }
  centerOn(card.x + card.w / 2, card.y + card.h / 2)
  nextTick(() => startEdit(card.id))
}
function guardTap(e: MouseEvent) {
  if (performance.now() - tapSelectAt < 500) {
    e.preventDefault()
    e.stopPropagation()
  }
}

// Roda di kanvas: Ctrl atau Cmd (juga pinch touchpad, yang dikirim browser sebagai wheel dengan ctrlKey) zoom di
// sekitar kursor; tanpa itu menggeser kanvas, Shift ke samping. Listener native { passive: false } supaya
// preventDefault menahan zoom halaman browser. Event digabung per frame lewat requestAnimationFrame, tanpa transisi.
let wheelFrame = 0
let wheelZoom = 1
let wheelPan = { dx: 0, dy: 0 }
let wheelAt = { x: 0, y: 0 }

// Wheel biasa di dalam editor atau bagian yang bisa digulir (mis. tabel lebar) menggulir bagian itu, bukan kanvas.
function scrollsInside(target: EventTarget | null, dx: number, dy: number) {
  for (let el = target as HTMLElement | null; el && el !== canvas.value; el = el.parentElement) {
    if (el.isContentEditable) return true
    const s = getComputedStyle(el)
    const canY = /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight
    const canX = /(auto|scroll)/.test(s.overflowX) && el.scrollWidth > el.clientWidth
    if ((canY && dy !== 0) || (canX && dx !== 0)) return true
  }
  return false
}

function onWheel(e: WheelEvent) {
  markActive()
  const zoomKey = e.ctrlKey || e.metaKey
  let { dx, dy } = wheelPixels(e, size.value.h || 800)
  if (!zoomKey && e.shiftKey && dx === 0) [dx, dy] = [dy, 0]
  if (!zoomKey && scrollsInside(e.target, dx, dy)) return
  e.preventDefault()
  const r = canvas.value!.getBoundingClientRect()
  if (zoomKey) {
    wheelZoom *= wheelZoomFactor(dy)
    wheelAt = { x: e.clientX - r.left, y: e.clientY - r.top }
  } else {
    wheelPan = { dx: wheelPan.dx + dx, dy: wheelPan.dy + dy }
  }
  if (!wheelFrame) wheelFrame = requestAnimationFrame(applyWheel)
}

function applyWheel() {
  wheelFrame = 0
  let v = view.value
  if (wheelZoom !== 1) v = zoomAt(v, wheelAt.x, wheelAt.y, v.zoom * wheelZoom)
  if (wheelPan.dx || wheelPan.dy) v = { ...v, x: v.x - wheelPan.dx, y: v.y - wheelPan.dy }
  wheelZoom = 1
  wheelPan = { dx: 0, dy: 0 }
  view.value = v
}

watch(canvas, (el, old) => {
  old?.removeEventListener('wheel', onWheel)
  el?.addEventListener('wheel', onWheel, { passive: false })
})

function resetZoom() {
  zoomBy(1 / view.value.zoom)
  announce.value = 'Zoom 100%.'
}

// ---------------------------------------------------------------------------------------------------------------
// Keyboard

let nudgeTimer: ReturnType<typeof setTimeout> | undefined
const nudgeStart = new Map<string, Geo>()

function nudge(dx: number, dy: number) {
  if (anyLocked.value) {
    lockedToast()
    return
  }
  // Event batas ikut task-nya (revisi 57d4).
  for (const id of [...selected.value, ...boundaryEvents(selected.value)]) {
    const c = byId.value.get(id)
    if (!c || c.column_id) continue
    if (!nudgeStart.has(id)) nudgeStart.set(id, { x: c.x, y: c.y })
    patchLocal(id, {
      x: clamp(c.x + dx, -COORD_LIMIT, COORD_LIMIT),
      y: clamp(c.y + dy, -COORD_LIMIT, COORD_LIMIT),
    })
  }
  announce.value = `${selected.value.size} kartu digeser.`
  clearTimeout(nudgeTimer)
  nudgeTimer = setTimeout(() => {
    const entries = [...nudgeStart].flatMap(([id, before]) => {
      const c = byId.value.get(id)
      return c ? [{ id, before, after: { x: c.x, y: c.y } }] : []
    })
    nudgeStart.clear()
    if (entries.length) record({ kind: 'layout', cards: entries })
    sendGeometry(entries.map((e) => ({ id: e.id, x: e.after.x, y: e.after.y })))
  }, 400)
}

// Shift dan panah atas atau bawah pada kartu di kolom menukar urutannya dengan tetangga (jalur keyboard untuk seret
// di dalam kolom).
function reorderInColumn(c: Card, dir: 'up' | 'down') {
  const sib = shownCards.value.filter((s) => s.column_id === c.column_id).sort((a, b) => a.y - b.y)
  const i = sib.findIndex((s) => s.id === c.id)
  const other = sib[dir === 'up' ? i - 1 : i + 1]
  if (i < 0 || !other) return
  const a = c.col_order ?? 0
  const b = other.col_order ?? 0
  const patches: CardPatch[] =
    a === b
      ? [{ id: c.id, col_order: dir === 'up' ? b - 1 : b + 1 }]
      : [
          { id: c.id, col_order: b },
          { id: other.id, col_order: a },
        ]
  for (const p of patches) patchLocal(p.id, { col_order: p.col_order })
  sendGeometry(patches)
  announce.value = dir === 'up' ? 'Kartu naik satu di kolom.' : 'Kartu turun satu di kolom.'
}

const arrows: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

function onKeydown(e: KeyboardEvent) {
  markActive()
  const target = e.target as HTMLElement
  // Saat kartu diedit, Escape yang tidak ditangkap editornya (mis. fokus masih di kartu, belum pindah ke isian)
  // tetap menutup editor; tombol lain dibiarkan untuk editor.
  if (editingId.value) {
    if (e.key === 'Escape') {
      e.preventDefault()
      stopEdit()
    }
    return
  }
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return
  if (onConnectorKey(e)) return
  // Menu klik kanan lewat keyboard: Shift+F10 atau tombol Menu.
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    e.preventDefault()
    openMenuFromKeyboard()
    return
  }
  const sc = findShortcut(e, KEY_ACTIONS)
  if (sc && actions[sc]) {
    e.preventDefault()
    actions[sc]!()
    return
  }
  const mod = e.ctrlKey || e.metaKey
  // Revisi 57d2: Spasi di kotak centang wireframe yang terfokus mencentang atau melepas centang (satu langkah
  // undo), bukan menahan geser kanvas.
  const check = focusedId.value ? byId.value.get(focusedId.value) : undefined
  if (e.key === ' ' && !mod && canWrite.value && check?.kind === 'shape' && isCheckbox(check)) {
    e.preventDefault()
    if (!e.repeat) toggleCheckbox(check)
    return
  }
  if (e.key === ' ' && !mod) {
    spaceHeld.value = true
    e.preventDefault()
    return
  }
  const dir = arrows[e.key]
  if (dir) {
    e.preventDefault()
    if (e.shiftKey && canWrite.value && selected.value.size > 0) {
      const only = selected.value.size === 1 ? byId.value.get([...selected.value][0]!) : undefined
      if (only?.column_id && (dir === 'up' || dir === 'down')) {
        reorderInColumn(only, dir)
        return
      }
      const step = mod ? GRID * 8 : GRID
      nudge(
        dir === 'left' ? -step : dir === 'right' ? step : 0,
        dir === 'up' ? -step : dir === 'down' ? step : 0,
      )
      return
    }
    const from = focusedId.value ? shownById.value.get(focusedId.value) : undefined
    const next = from ? nearestInDirection(from, shownCards.value, dir) : ordered.value[0]
    if (next) {
      select([next.id])
      focusCard(next.id)
    }
    return
  }
  if (mod) {
    const k = e.key.toLowerCase()
    if (k === 'a') {
      e.preventDefault()
      select(cards.value.map((c) => c.id))
      announce.value = `${cards.value.length} kartu terpilih.`
    } else if (k === 'z' && !e.shiftKey && canWrite.value) {
      e.preventDefault()
      runStep('undo')
    } else if (((k === 'z' && e.shiftKey) || k === 'y') && canWrite.value) {
      e.preventDefault()
      runStep('redo')
    } else if (k === 'c') {
      e.preventDefault()
      copySelection()
    } else if (k === 'd' && canWrite.value) {
      e.preventDefault()
      duplicateSelection()
    } else if (e.key === 'Enter' && canWrite.value && quickSource.value) {
      // Revisi 57d1: tambah bentuk tersambung searah alur.
      e.preventDefault()
      void addConnected(quickDir(quickSource.value.id))
    } else if (k === '0') {
      e.preventDefault()
      fit()
    } else if (k === '=' || k === '+') {
      e.preventDefault()
      zoomBy(1.25)
    } else if (k === '-') {
      e.preventDefault()
      zoomBy(0.8)
    }
    // Ctrl+V ditangani event paste, supaya isi clipboard sistem bisa dibaca.
    return
  }
  if (onMindKey(e)) return
  if (e.altKey) return
  switch (e.key) {
    case 'Enter': {
      const card = focusedId.value ? byId.value.get(focusedId.value) : undefined
      if (!card) return
      e.preventDefault()
      if (card.kind === 'board') openBoard(card)
      else if (offpageLink(card)) void followLink(card)
      else if (canWrite.value) startEdit(card.id)
      return
    }
    // F2 mengubah isi kartu terfokus; dipakai konektor bertaut, yang Enter-nya membuka tujuan (revisi 57d5).
    case 'F2': {
      const card = focusedId.value ? byId.value.get(focusedId.value) : undefined
      if (!card || !canWrite.value || card.kind === 'board') return
      e.preventDefault()
      startEdit(card.id)
      return
    }
    case 'Escape':
      // Di dalam grup: Escape keluar satu tingkat dan memilih grup itu utuh.
      if (groupScope.value.length) {
        e.preventDefault()
        exitGroup()
        return
      }
      if (selected.value.size > 0) {
        e.preventDefault()
        select([])
        announce.value = 'Pilihan dibatalkan.'
      }
      return
    case 'Delete':
    case 'Backspace':
      if (selected.value.size > 0) {
        e.preventDefault()
        removeSelected()
      }
      return
    case 'Home':
    case 'End': {
      e.preventDefault()
      const c = e.key === 'Home' ? ordered.value[0] : ordered.value.at(-1)
      if (c) {
        select([c.id])
        focusCard(c.id)
      }
      return
    }
    case 'n':
    case 'N':
      e.preventDefault()
      addCard('note')
      return
    // Dibaca dari e.key, bukan kode tombol: letak ? berbeda per tata letak keyboard.
    case '?':
      e.preventDefault()
      helpOpen.value = true
      return
    case 'g':
    case 'G':
      e.preventDefault()
      toggleGrid()
  }
}

function onKeyup(e: KeyboardEvent) {
  if (e.key === ' ') spaceHeld.value = false
}

// ---------------------------------------------------------------------------------------------------------------
// Riwayat

const historyOpen = ref(false)
const activity = shallowRef<Activity[]>([])
const historyState = ref<'loading' | 'error' | 'ok'>('loading')
const historyError = ref('')
// Revisi 80 O4: saring per orang, kelompok per hari, Tampilkan kartu, dan Pulihkan hapusan langsung dari Riwayat.
const historyWho = ref(0)
const historyNote = ref<{ text: string; bad?: boolean } | null>(null)
const historyBusy = ref('')

async function openHistory() {
  historyOpen.value = true
  historyNote.value = null
  await reloadHistory(false)
}

// quiet: muat ulang di latar (perubahan orang lain) tanpa mengganti daftar dengan teks memuat.
async function reloadHistory(quiet = true) {
  if (!quiet || historyState.value !== 'ok') historyState.value = 'loading'
  try {
    activity.value = (await boardActivity(bid.value)).activity
    historyState.value = 'ok'
  } catch (e) {
    if (quiet && historyState.value === 'ok') return
    historyError.value = e instanceof ApiError ? e.message : 'Riwayat gagal dimuat.'
    historyState.value = 'error'
  }
}

// Pesan WS yang menambah baris riwayat; beberapa yang beruntun digabung jadi satu muat ulang.
const HISTORY_EVENTS = new Set(['changed', 'deleted', 'moved', 'connectors', 'connectors_gone', 'renamed'])
let historyTimer: ReturnType<typeof setTimeout> | undefined
function scheduleHistoryReload() {
  clearTimeout(historyTimer)
  historyTimer = setTimeout(() => historyOpen.value && void reloadHistory(), 1500)
}

const historyPeople = computed(() => {
  const m = new Map<number, string>()
  for (const a of activity.value) if (!m.has(a.user_id)) m.set(a.user_id, a.user_name)
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'id'))
})
const historyDays = computed(() =>
  activityDays(
    historyWho.value ? activity.value.filter((a) => a.user_id === historyWho.value) : activity.value,
  ),
)

function historyBatch(a: Activity): string {
  return a.action === 'cards_deleted' && typeof a.summary.batch === 'string' ? a.summary.batch : ''
}

async function historyShow(id: string) {
  historyOpen.value = false
  listMode.value = false
  await nextTick()
  select([id])
  await focusCard(id)
}

// Pulihkan dari Riwayat: hak tulis dan isi Tempat sampah tetap dicek server. Kartu yang kembali dicatat sebagai satu
// langkah tambah, jadi Ctrl+Z membuangnya lagi.
async function historyRestore(batch: string) {
  if (historyBusy.value) return
  historyBusy.value = batch
  historyNote.value = null
  const before = new Set(cards.value.map((c) => c.id))
  try {
    const res = await saving(() => restoreBatch(batch))
    if (!res) {
      historyNote.value = { text: 'Koneksi terputus. Pemulihan dikirim saat tersambung lagi.' }
      return
    }
    await load(true)
    const ids = cards.value.filter((c) => !before.has(c.id)).map((c) => c.id)
    if (ids.length) record({ kind: 'create', ids })
    historyNote.value = {
      text: ids.length
        ? `${ids.length} kartu dipulihkan. Urungkan dengan ${keyLabel('undo')} kalau keliru.`
        : 'Isi Tempat sampah dipulihkan.',
    }
    await reloadHistory()
  } catch (e) {
    historyNote.value = {
      text: e instanceof ApiError ? e.message : 'Pemulihan gagal. Coba lagi.',
      bad: true,
    }
  } finally {
    historyBusy.value = ''
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Cari di papan ini dan daftar pintasan (revisi 80 O4)

const helpOpen = ref(false)
const findOpen = ref(false)
const findQ = ref('')
const findIdx = ref(-1)
const findInput = ref<HTMLInputElement | null>(null)
// Kartu di cabang mind map yang dilipat tidak ikut: tidak terlihat dan tidak bisa dipilih.
const findHits = computed(() =>
  findOpen.value
    ? findCards(
        cards.value.filter((c) => !mind.value.hidden.has(c.id)),
        findQ.value,
      )
    : [],
)
watch(findQ, () => (findIdx.value = -1))
const findStatus = computed(() => {
  const n = findHits.value.length
  if (!findQ.value.trim()) return ''
  if (!n) return 'Tidak ada yang cocok'
  return findIdx.value >= 0 ? `${findIdx.value + 1} dari ${n}` : `${n} kartu`
})

async function openFind() {
  if (state.value !== 'ok') return
  listMode.value = false
  findOpen.value = true
  await nextTick()
  findInput.value?.focus()
  findInput.value?.select()
}

function closeFind() {
  // Fokus kembali ke kartu yang ditemukan (bisa langsung diubah atau dihapus), kalau tidak ke kanvas. Dibaca sebelum
  // bar ditutup: hasil cari kosong begitu findOpen false.
  const id = findIdx.value >= 0 ? findHits.value[findIdx.value] : undefined
  findOpen.value = false
  if (id && byId.value.has(id)) void focusCard(id)
  else canvas.value?.focus()
}

function findStep(dir: 1 | -1) {
  const hits = findHits.value
  if (!hits.length) return
  findIdx.value = (findIdx.value + dir + hits.length) % hits.length
  const id = hits[findIdx.value]!
  const c = shownById.value.get(id) ?? byId.value.get(id)
  if (!c) return
  select([id])
  focusedId.value = id
  // Di bawah zoom level of detail isi kartu tidak terbaca, jadi hasil cari dibawa ke 100%.
  const z = view.value.zoom < LOD_ZOOM ? 1 : view.value.zoom
  view.value = {
    zoom: z,
    x: size.value.w / 2 - (c.x + c.w / 2) * z,
    y: size.value.h / 2 - (c.y + c.h / 2) * z,
  }
  announce.value = `Kartu ${findIdx.value + 1} dari ${hits.length}: ${cardTitle(c)}`
}

function onFindKey(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault()
    findStep(e.shiftKey ? -1 : 1)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeFind()
  } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') {
    // Ctrl+F kedua memilih teks cari, bukan membuka pencarian browser yang tidak melihat kartu di luar layar.
    e.preventDefault()
    findInput.value?.select()
  }
}

watch(
  boardKey,
  () => {
    flushNotes()
    if (editingId.value) send({ t: 'unlock', card: editingId.value })
    selected.value = new Set()
    editingId.value = null
    focusedId.value = null
    titleEditing.value = false
    searchOpen.value = false
    findOpen.value = false
    findQ.value = ''
    historyOpen.value = false
    historyWho.value = 0
    remoteLocks.value = {}
    remoteGrabs.value = {}
    remoteSel.value = {}
    remoteMoves.value = new Map()
    cursors.value = {}
    connectors.value = []
    connectorIds.value = null
    commentsFor.value = null
    moveOpen.value = false
    history.undo.length = 0
    history.redo.length = 0
    historyVersion.value++
    closeSearch()
    load()
  },
  { immediate: true },
)

function onVisibility() {
  checkIdle()
}
onMounted(() => document.addEventListener('visibilitychange', onVisibility))

onBeforeUnmount(() => {
  stopPen()
  window.removeEventListener('keydown', onPenEscape)
  flushNotes()
  if (editingId.value) send({ t: 'unlock', card: editingId.value })
  socket?.stop()
  abort?.abort()
  canvas.value?.removeEventListener('wheel', onWheel)
  cancelAnimationFrame(wheelFrame)
  ro?.disconnect()
  clearTimeout(toastTimer)
  clearInterval(sweepTimer)
  clearInterval(lockBeat)
  endToolDrag()
  document.removeEventListener('pointerdown', onDocPointer)
  document.removeEventListener('paste', onPaste)
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', onUp)
})

// Tombol teks bar pilihan, sama dengan toolbar pena (WbPenBar).
const barBtn =
  'inline-flex min-h-11 shrink-0 items-center gap-1 justify-center rounded-card px-3 text-sm font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark aria-expanded:bg-canvas disabled:opacity-50'
const btn =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-card border border-line bg-surface px-3 font-medium hover:bg-canvas active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark'
const iconBtn =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-card border border-line bg-surface hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark aria-pressed:bg-accent aria-pressed:text-on-accent disabled:opacity-50'
// Tombol toggle bergaya sama dengan btn; keadaan tertekan memakai warna accent seperti iconBtn.
const pressed = 'aria-pressed:bg-accent aria-pressed:text-on-accent aria-pressed:hover:bg-accent-hover'
const toolBtn =
  'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-card px-1 text-xs text-ink hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-mark touch-none'
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- Bar atas: lokasi, judul, cari, status simpan, riwayat. -->
    <div
      class="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1.5"
    >
      <nav aria-label="Lokasi papan" class="hidden min-w-0 max-xl:order-first md:block">
        <ol class="flex flex-wrap items-center gap-x-1 text-sm text-ink-muted">
          <template v-for="(c, i) in crumbs.slice(0, -1)" :key="c.id">
            <li class="min-w-0">
              <RouterLink
                :to="crumbLink(i)"
                class="inline-flex min-h-11 items-center break-all underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-mark"
              >
                {{ c.title }}
              </RouterLink>
            </li>
            <li aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                class="size-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
            </li>
          </template>
        </ol>
      </nav>
      <RouterLink
        v-if="parentCrumb"
        :to="crumbLink(crumbs.length - 2)"
        :class="iconBtn"
        class="max-xl:order-first md:hidden"
        :aria-label="`Kembali ke ${parentCrumb.title}`"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          class="size-5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
        >
          <path d="M15 6l-6 6 6 6" />
        </svg>
      </RouterLink>

      <!-- Di bawah 1280 px lokasi dan judul mengisi baris pertama, kontrol di baris kedua (pemisah basis-full di bawah),
           supaya judul selalu terbaca dan tinggi bar tidak berubah saat penanda simpan berganti teks. -->
      <div class="flex min-w-0 flex-1 items-center gap-1 max-xl:order-first">
        <template v-if="titleEditing">
          <label :for="`${uid}-title`" class="sr-only">Judul papan</label>
          <input
            :id="`${uid}-title`"
            ref="titleInput"
            v-model="titleDraft"
            maxlength="120"
            :aria-invalid="titleError ? 'true' : undefined"
            :aria-describedby="titleError ? `${uid}-title-err` : undefined"
            class="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-2 text-lg font-bold"
            @keydown="onTitleKey"
            @blur="saveTitle"
          />
          <p v-if="titleError" :id="`${uid}-title-err`" role="alert" class="text-sm text-danger">
            {{ titleError }}
          </p>
        </template>
        <template v-else>
          <h1 class="min-w-0 truncate text-lg font-bold">{{ board?.title ?? 'Whiteboard' }}</h1>
          <button
            v-if="board?.can_rename"
            ref="titleButton"
            type="button"
            :class="iconBtn"
            class="border-transparent"
            aria-label="Ubah judul papan"
            title="Ubah judul papan"
            @click="editTitle"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linejoin="round"
            >
              <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />
            </svg>
          </button>
        </template>
      </div>

      <!-- Di ponsel kepala tetap satu baris (revisi 65 M4), jadi pemisah baris hanya untuk 768 sampai 1279 px. -->
      <div aria-hidden="true" class="hidden basis-full max-xl:order-first md:max-xl:block"></div>

      <!-- Kehadiran (W2): orang lain di papan ini, warna tetap per orang, redup saat diam. Klik mengikuti kursornya. -->
      <ul v-if="others.length" aria-label="Orang lain di papan ini" class="flex items-center">
        <li v-for="p in others.slice(0, presenceMax)" :key="p.id">
          <button
            type="button"
            class="inline-flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-mark"
            :class="p.idle ? 'opacity-50' : ''"
            :data-collab="p.color"
            :aria-label="`${p.name}${p.editing ? ', sedang mengedit' : ''}${p.idle ? ', diam' : ''}${p.tabs > 1 ? `, ${p.tabs} tab` : ''}. Ikuti kursornya`"
            :title="`${p.name}${p.idle ? ' (diam)' : ''}`"
            data-testid="wb-presence"
            @click="follow(p)"
          >
            <span class="wb-presence-ring inline-flex rounded-full">
              <UserAvatar :user-id="p.id" :name="p.name" :avatar-id="p.avatar_id" size="sm" decorative />
            </span>
          </button>
        </li>
        <li v-if="others.length > presenceMax" class="px-1 text-sm text-ink-muted">
          +{{ others.length - presenceMax }}
        </li>
      </ul>

      <!-- Di ponsel kolom cari dibuka dari menu dan menempel selebar baris kepala, jadi pembungkus ini tidak relative. -->
      <div ref="searchBox" class="flex items-center gap-2 md:relative" @keydown="onSearchKey">
        <form
          :id="`${uid}-search`"
          role="search"
          class="max-md:absolute max-md:inset-x-3 max-md:top-full max-md:z-30 max-md:mt-1 max-md:rounded-card max-md:border max-md:border-line max-md:bg-surface max-md:p-2 max-md:shadow-menu"
          :class="searchOpen ? '' : 'max-md:hidden'"
          novalidate
          @submit.prevent="search"
        >
          <label :for="`${uid}-q`" class="sr-only">Cari papan dan isi kartu</label>
          <input
            :id="`${uid}-q`"
            v-model="query"
            type="search"
            enterkeyhint="search"
            maxlength="100"
            placeholder="Cari papan dan kartu"
            :aria-invalid="searchError ? 'true' : undefined"
            :aria-describedby="searchError ? `${uid}-qerr` : undefined"
            class="min-h-11 w-full rounded-card border border-line bg-surface px-3 md:w-56"
          />
          <div
            v-if="results || searchError"
            class="z-30 mt-1 max-h-72 overflow-y-auto rounded-card border border-line bg-surface shadow-menu md:absolute md:right-0 md:w-80"
          >
            <p v-if="searchError" :id="`${uid}-qerr`" role="alert" class="p-3 text-sm text-danger">
              {{ searchError }}
            </p>
            <p
              v-else-if="results && results.length === 0 && cardHits.length === 0"
              role="status"
              class="p-3 text-sm text-ink-muted"
            >
              Tidak ada papan atau kartu yang cocok.
            </p>
            <template v-else-if="results">
              <p v-if="results.length" :id="`${uid}-qb`" class="px-3 pt-2 text-sm font-semibold">Papan</p>
              <ul v-if="results.length" :aria-labelledby="`${uid}-qb`">
                <li v-for="r in results" :key="r.id">
                  <RouterLink
                    :to="{ name: 'whiteboard-board', params: { id: r.id } }"
                    class="flex min-h-11 flex-col justify-center px-3 py-2 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-mark"
                  >
                    <span class="font-semibold break-words">{{ r.title }}</span>
                    <span class="text-sm text-ink-muted">{{ r.path }}</span>
                  </RouterLink>
                </li>
              </ul>
              <p v-if="cardHits.length" :id="`${uid}-qc`" class="px-3 pt-2 text-sm font-semibold">Kartu</p>
              <ul v-if="cardHits.length" :aria-labelledby="`${uid}-qc`" data-testid="wb-search-cards">
                <li v-for="h in cardHits" :key="h.id">
                  <RouterLink
                    :to="{ name: 'whiteboard-board', params: { id: h.board_id }, query: { kartu: h.id } }"
                    class="flex min-h-11 flex-col justify-center px-3 py-2 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-mark"
                    @click="closeSearch"
                  >
                    <span class="break-words [overflow-wrap:anywhere]">{{ h.snippet }}</span>
                    <span class="text-sm text-ink-muted">{{ kindLabel[h.kind] }} di {{ h.board }}</span>
                  </RouterLink>
                </li>
              </ul>
            </template>
          </div>
        </form>
      </div>

      <p
        class="inline-flex min-h-11 items-center gap-1.5 text-sm"
        :class="saveError ? 'text-danger' : 'text-ink-muted'"
        role="status"
      >
        <svg
          v-if="saveError"
          aria-hidden="true"
          viewBox="0 0 24 24"
          class="size-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <path d="M12 8v5M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18" />
        </svg>
        <span data-testid="wb-save">{{ saveLabel }}</span>
        <span v-if="saveError" class="sr-only">: {{ saveError }}</span>
      </p>
      <RowMenu
        v-if="phone"
        label="Opsi papan"
        :items="[
          { label: 'Cari papan dan kartu', action: openSearch },
          { label: 'Cari di papan ini', action: openFind },
          { label: 'Riwayat papan', action: openHistory },
          leading
            ? { label: 'Selesai mengajak', action: stopLead }
            : { label: 'Ajak ke tampilanku', action: startLead },
          {
            label: listMode ? 'Tampilkan kanvas' : 'Tampilkan daftar',
            action: () => (listMode = !listMode),
          },
          ...(otherBoards ? [{ label: 'Papan divisi lain', action: () => (divisionPicker = true) }] : []),
        ]"
      />
      <template v-else>
        <button type="button" :class="btn" title="Riwayat papan" @click="openHistory">Riwayat</button>
        <button
          v-if="state === 'ok'"
          type="button"
          :class="[btn, pressed]"
          :aria-pressed="leading ? 'true' : 'false'"
          :title="`Semua orang di papan ini mengikuti posisi dan zoom-mu (${keyLabel('followMe')})`"
          data-testid="wb-lead"
          @click="leading ? stopLead() : startLead()"
        >
          Ajak ke tampilanku
        </button>
        <!-- W4: Tampilan Daftar (jalur pembaca layar dan ponsel kecil), ekspor, dan tanda template. -->
        <button
          type="button"
          :class="[btn, pressed]"
          :aria-pressed="listMode ? 'true' : 'false'"
          title="Tampilkan kartu sebagai daftar"
          @click="listMode = !listMode"
        >
          Daftar
        </button>
        <button
          v-if="otherBoards"
          type="button"
          :class="btn"
          data-testid="wb-division-open"
          @click="divisionPicker = true"
        >
          Papan divisi lain
        </button>
      </template>
      <button v-if="state === 'ok'" type="button" :class="btn" class="max-md:hidden" @click="openExport">
        Ekspor
      </button>
      <button
        v-if="canWrite && board && !board.is_root"
        type="button"
        :class="[btn, pressed]"
        class="max-md:hidden"
        :aria-pressed="board.is_template ? 'true' : 'false'"
        title="Tandai papan ini sebagai template yang bisa disalin dari papan lain"
        @click="toggleTemplate"
      >
        Jadikan template
      </button>
      <span
        v-else-if="board?.is_template"
        class="inline-flex min-h-11 items-center rounded-chip border border-line px-2 text-sm"
      >
        Template
      </span>
      <p v-if="saveError" class="w-full text-sm text-danger">{{ saveError }}</p>
      <p v-if="readOnlyNote" class="w-full text-sm text-ink-muted" data-testid="wb-readonly">
        {{ readOnlyNote }}
      </p>
    </div>

    <div class="relative flex min-h-0 flex-1">
      <!-- Sidebar alat (mulai 768 px). Klik menaruh kartu di tengah layar, seret menaruhnya di titik lepas. -->
      <aside
        aria-label="Alat papan"
        class="hidden w-20 shrink-0 flex-col justify-between border-r border-line bg-surface p-1.5 md:flex"
      >
        <ul v-if="canWrite" class="flex flex-col gap-1">
          <li v-for="t in tools" :key="t.kind">
            <button
              type="button"
              :class="toolBtn"
              :title="`${t.label}: klik untuk menaruh di tengah, atau seret ke kanvas`"
              @pointerdown="onToolDown(t.kind, $event)"
              @click="onToolClick(t.kind)"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-6"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path :d="t.path" />
              </svg>
              {{ t.label }}
            </button>
          </li>
        </ul>
        <span v-if="!canWrite" class="px-1 py-2 text-center text-xs text-ink-muted">Hanya baca</span>
        <button type="button" :class="toolBtn" @click="openTrash">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            class="size-6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </svg>
          Tempat sampah
        </button>
      </aside>

      <div class="relative min-w-0 flex-1">
        <LoadingSkeleton
          v-if="state === 'loading'"
          class="h-full overflow-hidden bg-canvas p-6"
          label="Memuat papan..."
          shape="cards"
          :rows="6"
        />
        <div v-else-if="state === 'error' && locked" class="mx-auto w-full max-w-xl p-4">
          <AccessLocked kind="whiteboard" :division="locked" @back="router.push({ name: 'whiteboard' })" />
        </div>
        <div
          v-else-if="state === 'error'"
          class="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
          role="alert"
        >
          <p>{{ loadError }}</p>
          <div class="flex flex-wrap justify-center gap-2">
            <button type="button" :class="btn" @click="load()">Coba lagi</button>
            <RouterLink :to="{ name: 'whiteboard' }" :class="btn">Ke papan Whiteboard</RouterLink>
          </div>
        </div>

        <div
          v-show="state === 'ok' && !listMode"
          :id="`${uid}-canvas`"
          ref="canvas"
          role="application"
          :aria-label="`Kanvas papan ${board?.title ?? ''}`"
          :aria-describedby="`${uid}-help`"
          tabindex="-1"
          class="wb-canvas absolute inset-0 touch-none overflow-hidden bg-canvas outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-mark"
          :class="spaceHeld || panMode ? 'cursor-grab' : ''"
          @pointerdown="onCanvasDown"
          @pointermove="onCanvasPointerMove"
          @keydown="onKeydown"
          @keyup="onKeyup"
          @dblclick="onCanvasDblClick"
          @contextmenu="onContextMenu"
          @dragover="onDragOver"
          @dragleave="fileOver = false"
          @drop="onDrop"
        >
          <div
            v-if="gridShown"
            ref="gridEl"
            aria-hidden="true"
            class="wb-grid pointer-events-none absolute"
          />
          <div ref="world" class="wb-world absolute top-0 left-0 origin-top-left">
            <WbIsland>
              <WbConnector
                v-for="l in lines"
                :key="l.id"
                :line="l"
                :selected="selectedConnector === l.id"
                :zoom="zoom"
                @select="onConnectorSelect"
                @open="connectorIds = [$event]"
              />
              <!-- Bingkai grup terpilih (revisi 50): putus-putus di sekeliling seluruh anggotanya. -->
              <div
                v-for="(f, i) in groupFrames"
                :key="`grup-${i}`"
                aria-hidden="true"
                class="wb-group-frame pointer-events-none absolute top-0 left-0"
                :style="{
                  transform: `translate(${f.x}px, ${f.y}px)`,
                  width: `${f.w}px`,
                  height: `${f.h}px`,
                  '--wb-ring': `${2 / zoom}px`,
                }"
                data-testid="wb-group-frame"
              />
            </WbIsland>
            <template v-for="c in rendered" :key="c.id">
              <WbInk
                v-if="c.kind === 'drawing'"
                :ref="(inst) => setCardRef(c.id, inst)"
                :card="c"
                :selected="selected.has(c.id)"
                :focusable="rovingId === c.id"
                :zoom="zoom"
                :dragged="dragged(c)"
                :dx="0"
                :dy="0"
                :pen="penOn"
                :remote="remoteFor(c.id)"
                @focus="onCardFocus"
                @grab="onCardGrab(c, $event)"
              />
              <WbCard
                v-else
                :ref="(inst) => setCardRef(c.id, inst)"
                :card="c"
                :layer="layers.get(c.id)"
                :locked-by="
                  remoteLocks[c.id] && remoteLocks[c.id]!.id !== myId ? remoteLocks[c.id]!.name : null
                "
                :lane-edit="laneEdit?.id === c.id ? laneEdit : null"
                :selected="selected.has(c.id)"
                :editing="editingId === c.id"
                :can-write="canWrite"
                :focusable="rovingId === c.id"
                :zoom="zoom"
                :dragged="dragged(c)"
                :dx="gestureResizeId === c.id ? resizeDelta.dx : 0"
                :dy="gestureResizeId === c.id ? resizeDelta.dy : 0"
                :dw="gestureResizeId === c.id ? resizeDelta.dw : 0"
                :lifted="lifting && dragged(c)"
                :dh="gestureResizeId === c.id ? resizeDelta.dh : 0"
                :rotation="rotateDraft?.id === c.id ? rotateDraft.deg : null"
                :remote="remoteFor(c.id)"
                :caret="editHint?.id === c.id ? editHint : null"
                :readonly-by="readonlyFor?.id === c.id ? readonlyFor.name : null"
                :panning="imagePan === c.id"
                :aria-describedby="mindHint && selected.has(c.id) ? 'wb-mind-hint' : undefined"
                @focus="onCardFocus"
                @grab="onCardGrab(c, $event)"
                @resize="(e: PointerEvent, h?: Handle) => onResizeStart(c, e, h)"
                @rotate="onRotateStart(c, $event)"
                @live="(v: Card['content']) => (sendDraft(c.id, v), fitClassLive(c.id))"
                @close="stopEdit"
                @note="onNoteInput(c.id, $event)"
                @heading="onHeading(c.id, $event)"
                @draft="onHeadingDraft(c.id, $event)"
                @rename="onRenameRef(c.id, $event)"
                @checklist="onChecklist(c.id, $event)"
                @table="onTable(c.id, $event)"
                @content="onCardContent(c.id, $event)"
                @comments="commentsFor = c.id"
                @add-lane="addLaneTo(c.id)"
                @notice="showToast($event)"
                @row-port="(r: string, s: 'left' | 'right', e: PointerEvent) => onRowPort(c.id, r, s, e)"
                @pan-done="imagePan = null"
              />
            </template>
            <!-- Tombol lipat cabang mind map (revisi 57c): lapisan sendiri di atas garis, karena tombolnya di titik keluar
                 garis anak dan garis otomatis digambar di atas kartu ujungnya. -->
            <button
              v-for="f in mindFolds"
              :key="`lipat-${f.id}`"
              type="button"
              class="group absolute z-[1000000001] flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
              :style="f.style"
              :aria-expanded="!f.folded"
              :aria-label="
                f.folded
                  ? `Buka cabang ${f.label}, ${f.kids} anak tersembunyi`
                  : `Lipat cabang ${f.label}, ${f.kids} anak`
              "
              :data-mind-fold="f.id"
              @pointerdown.stop
              @dblclick.stop
              @keydown.enter.stop
              @keydown.space.stop
              @click.stop="toggleFold(f.id)"
            >
              <!-- Lingkaran kecil terlihat; area sentuhnya seluruh tombol (44 px layar). -->
              <span
                class="flex h-1/2 min-w-1/2 items-center justify-center rounded-full border border-line bg-surface px-1 text-xs font-semibold text-ink group-hover:bg-canvas"
              >
                <template v-if="f.folded">+{{ f.kids }}</template>
                <svg
                  v-else
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  class="size-3/4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                >
                  <path d="M3 8h10" />
                </svg>
              </span>
            </button>
            <!-- Tambah bentuk tersambung (revisi 57d1), di atas garis seperti tombol lipat. -->
            <button
              v-for="q in quickAdds"
              :key="`tambah-${q.dir}`"
              type="button"
              class="group absolute z-[1000000001] flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
              :style="q.style"
              :aria-label="`Tambah bentuk tersambung di ${q.label}`"
              :title="`Tambah bentuk tersambung di ${q.label} (${keyLabel('quickAdd')})`"
              :data-quick-add="q.dir"
              @pointerdown.stop
              @dblclick.stop
              @keydown.enter.stop
              @keydown.space.stop
              @click.stop="addConnected(q.dir)"
            >
              <span
                class="flex size-2/3 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-menu group-hover:bg-canvas"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  class="size-1/2"
                  :class="{
                    'rotate-90': q.dir === 'down',
                    'rotate-180': q.dir === 'left',
                    '-rotate-90': q.dir === 'up',
                  }"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
                </svg>
              </span>
            </button>
            <WbIsland>
              <WbDiagramHandles
                v-if="portHandles.length || selectedStops || tempLine"
                :zoom="zoom"
                :ports="portHandles"
                :stops="selectedStops"
                :no-insert="selectedIsMessage"
                :temp="tempLine"
                @port="onPortDown"
                @bend="(i: number, e: PointerEvent) => onBendDown(i, false, e)"
                @insert="(i: number, e: PointerEvent) => onBendDown(i, true, e)"
                @unbend="onUnbend"
              />
            </WbIsland>
            <!-- Goresan yang sedang digambar (sendiri dan orang lain) dan yang belum dijawab server. -->
            <svg
              v-if="inkLayer.length"
              aria-hidden="true"
              class="pointer-events-none absolute top-0 left-0 z-[1000000002] overflow-visible"
              data-testid="wb-ink-live"
              width="1"
              height="1"
            >
              <path
                v-for="(k, i) in inkLayer"
                :key="i"
                :d="inkPath(k.points)"
                fill="none"
                :stroke-width="k.width"
                stroke-linecap="round"
                stroke-linejoin="round"
                :style="{ stroke: inkColor(k.color) }"
              />
            </svg>
            <!-- Panduan seret (revisi 76 D9): garis sejajar dan jarak ke tetangga terdekat, tebal 1 px layar. Hanya
                 penanda visual; letak akhirnya diumumkan lewat live region seperti seret biasa. -->
            <WbIsland>
              <template v-if="guides">
                <div
                  v-for="(l, i) in guides.lines"
                  :key="`sejajar-${i}`"
                  aria-hidden="true"
                  class="pointer-events-none absolute top-0 left-0 z-[1000000002] bg-mark"
                  data-testid="wb-guide-line"
                  :style="{
                    transform: `translate(${l.x1}px, ${l.y1}px)`,
                    width: `${Math.max(l.x2 - l.x1, 1 / zoom)}px`,
                    height: `${Math.max(l.y2 - l.y1, 1 / zoom)}px`,
                  }"
                />
                <template v-for="(g, i) in guides.gaps" :key="`jarak-${i}`">
                  <div
                    aria-hidden="true"
                    class="pointer-events-none absolute top-0 left-0 z-[1000000002] bg-ink-muted"
                    :style="{
                      transform: `translate(${g.x1}px, ${g.y1}px)`,
                      width: `${Math.max(g.x2 - g.x1, 1 / zoom)}px`,
                      height: `${Math.max(g.y2 - g.y1, 1 / zoom)}px`,
                    }"
                  />
                  <span
                    aria-hidden="true"
                    class="pointer-events-none absolute top-0 left-0 z-[1000000002] rounded-chip border border-line bg-surface px-1 text-xs whitespace-nowrap text-ink"
                    data-testid="wb-guide-gap"
                    :style="{
                      transform: `translate(${(g.x1 + g.x2) / 2}px, ${(g.y1 + g.y2) / 2}px) scale(${1 / zoom}) translate(-50%, -50%)`,
                      transformOrigin: '0 0',
                    }"
                    >{{ g.gap }} px</span
                  >
                </template>
              </template>
            </WbIsland>
          </div>
          <!-- Mode pena: lapisan penangkap penunjuk di atas semua kartu. -->
          <div
            v-if="penOn"
            class="absolute inset-0 z-[15] touch-none"
            :class="penEraser ? 'cursor-cell' : 'cursor-crosshair'"
            data-testid="wb-pen-surface"
            @pointerdown="onPenDown"
            @pointermove="onPenMove"
            @pointerup="onPenUp"
            @pointercancel="onPenUp"
          />
          <WbCursors :cursors="cursorList" :size="size" :view-of="viewOf" />
          <div
            v-if="box"
            aria-hidden="true"
            class="pointer-events-none absolute border border-dashed border-mark bg-mark/10"
            :style="{ left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` }"
          />
          <div
            v-if="fileOver"
            aria-hidden="true"
            class="pointer-events-none absolute inset-2 rounded-card border-2 border-dashed border-mark"
          />
          <div
            v-if="cards.length === 0"
            class="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-ink-muted"
          >
            <p class="max-w-sm">
              {{
                canWrite
                  ? 'Papan masih kosong. Tambah kartu dari alat di kiri (di ponsel: tombol Tambah), atau tekan N.'
                  : 'Papan ini masih kosong.'
              }}
            </p>
          </div>
        </div>

        <WbPenBar
          v-if="state === 'ok' && penOn && !listMode"
          :color="penColor"
          :width="penWidth"
          :eraser="penEraser"
          :can-undo="!!penObject"
          @color="penColor = $event"
          @width="penWidth = $event"
          @eraser="penEraser = $event"
          @undo="undoStroke"
          @done="stopPen"
        />
        <!-- Bar pilihan (revisi 52): palet warna, Aksi (menu yang sama dengan klik kanan), Hapus. Panel format teks
             menempel di kartu yang diedit sejak revisi 76 (WbFormatBar). -->
        <div
          v-if="state === 'ok' && canWrite && selected.size > 0 && !penOn && !listMode"
          class="pointer-events-none absolute top-2 right-2 left-2 z-20 flex flex-wrap items-start gap-2"
        >
          <div
            class="pointer-events-auto flex max-w-full flex-wrap items-center gap-0.5 rounded-card border border-line bg-surface p-1 shadow-menu"
            data-testid="wb-selbar"
            @click.capture="guardTap"
          >
            <WbPicker
              v-if="onlyDrawings"
              label="Warna coretan terpilih"
              compact
              class="border-0"
              :options="penOptions"
              :model-value="null"
              @update:model-value="recolorDrawings"
            />
            <WbPicker
              v-else
              label="Warna kartu terpilih"
              compact
              class="border-0"
              :options="cardColorOptions"
              :model-value="selectionColor === 'campuran' ? null : selectionColor"
              :mixed="selectionColor === 'campuran'"
              :extras="colorExtras"
              @update:model-value="pickCardColor"
            />
            <span aria-hidden="true" class="mx-0.5 h-6 w-px bg-line" />
            <button
              v-if="selected.size === 1 && byId.get([...selected][0]!)?.kind !== 'link'"
              type="button"
              :class="barBtn"
              @click="startEdit([...selected][0]!)"
            >
              {{ byId.get([...selected][0]!)?.kind === 'board' ? 'Ubah judul' : 'Ubah isi' }}
            </button>
            <!-- Revisi 57d5: konektor halaman lain yang bertaut; juga Enter pada kartunya dan menu klik kanan. -->
            <button
              v-if="selected.size === 1 && offpageLink(byId.get([...selected][0]!))"
              type="button"
              :class="barBtn"
              data-testid="wb-follow-link"
              @click="followLink(byId.get([...selected][0]!)!)"
            >
              Buka tujuan
            </button>
            <button
              type="button"
              :class="barBtn"
              aria-haspopup="menu"
              :aria-expanded="menu?.opener?.dataset.menuButton === 'bar' ? 'true' : 'false'"
              data-menu-button="bar"
              @click="openBarMenu"
            >
              Aksi
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                class="size-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
            </button>
            <button type="button" :class="barBtn" class="text-urgent" @click="removeSelected">
              Hapus {{ selected.size }} kartu
            </button>
            <!-- Revisi 57d: petunjuk pintasan mind map; juga dibaca pembaca layar lewat aria-describedby kartunya. Di
                 layar sempit hanya untuk pembaca layar (bar pilihan sudah dua baris, pintasan keyboard jarang). -->
            <template v-if="mindHint">
              <span aria-hidden="true" class="mx-0.5 hidden h-6 w-px bg-line md:block" />
              <p
                id="wb-mind-hint"
                class="sr-only px-2 text-sm text-ink-muted md:not-sr-only"
                data-testid="wb-mind-hint"
              >
                Tab: anak, Enter: sejajar, F2: ubah teks
              </p>
            </template>
          </div>
        </div>
        <!-- Bar garis terpilih (revisi 53): Aksi membuka menu yang sama dengan klik kanan pada garis (urutan, gaya). -->
        <div
          v-else-if="state === 'ok' && canWrite && selectedConnector && !penOn && !listMode"
          class="pointer-events-none absolute top-2 right-2 left-2 z-20 flex flex-wrap items-start gap-2"
        >
          <div
            class="pointer-events-auto flex max-w-full flex-wrap items-center gap-0.5 rounded-card border border-line bg-surface p-1 shadow-menu"
            data-testid="wb-selbar"
          >
            <button type="button" :class="barBtn" @click="connectorIds = [selectedConnector]">
              Gaya garis
            </button>
            <button
              type="button"
              :class="barBtn"
              aria-haspopup="menu"
              :aria-expanded="menu?.opener?.dataset.menuButton === 'bar' ? 'true' : 'false'"
              data-menu-button="bar"
              @click="openBarMenu"
            >
              Aksi
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                class="size-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
            </button>
            <button
              type="button"
              :class="barBtn"
              class="text-urgent"
              @click="(onConnectorRemove(selectedConnector), (selectedConnector = null))"
            >
              Hapus garis
            </button>
          </div>
        </div>

        <!-- Terputus (W2): penanda tetap, bukan toast; perubahan menunggu di antrean sampai tersambung lagi. -->
        <p
          v-if="state === 'ok' && (sockState !== 'open' || netDown)"
          class="absolute top-2 left-1/2 z-30 max-w-[calc(100%-1rem)] -translate-x-1/2 rounded-card border border-line bg-surface px-3 py-2 text-sm shadow-menu"
          role="status"
          data-testid="wb-offline"
        >
          Terputus, menyambung ulang. Perubahan disimpan saat tersambung lagi.
        </p>

        <!-- Cari di papan ini (revisi 80 O4): kanan atas di desktop, di bawah bar pilihan di ponsel. -->
        <form
          v-if="findOpen && state === 'ok' && !listMode"
          role="search"
          aria-label="Cari di papan ini"
          class="absolute top-2 right-2 z-30 flex w-[min(24rem,calc(100%-1rem))] items-center gap-1 rounded-card border border-line bg-surface p-1 shadow-menu max-md:top-28"
          data-testid="wb-find"
          @submit.prevent="findStep(1)"
        >
          <label :for="`${uid}-find`" class="sr-only">Teks yang dicari di papan ini</label>
          <input
            :id="`${uid}-find`"
            ref="findInput"
            v-model="findQ"
            type="search"
            enterkeyhint="search"
            autocomplete="off"
            placeholder="Cari di papan ini"
            class="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-mark"
            @keydown="onFindKey"
          />
          <span
            class="shrink-0 px-1 text-sm text-ink-muted tabular-nums"
            role="status"
            data-testid="wb-find-status"
          >
            {{ findStatus }}
          </span>
          <button
            type="button"
            :class="iconBtn"
            class="border-transparent"
            aria-label="Hasil sebelumnya"
            title="Hasil sebelumnya (Shift Enter)"
            :disabled="!findHits.length"
            @click="findStep(-1)"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M6 15l6-6 6 6" />
            </svg>
          </button>
          <button
            type="button"
            :class="iconBtn"
            class="border-transparent"
            aria-label="Hasil berikutnya"
            title="Hasil berikutnya (Enter)"
            :disabled="!findHits.length"
            @click="findStep(1)"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            :class="iconBtn"
            class="border-transparent"
            aria-label="Tutup pencarian di papan"
            title="Tutup (Escape)"
            @click="closeFind"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </form>

        <!-- Minimap mulai 768 px: persegi per kartu dan bingkai layar, klik memindah tampilan ke titik itu. -->
        <WbMinimap
          v-if="state === 'ok' && !listMode && !phone"
          :cards="shownCards"
          :size="size"
          :view-of="viewOf"
          @go="centerOn"
        />

        <WbListView
          v-if="state === 'ok' && listMode"
          class="absolute inset-0"
          :cards="shownCards"
          :can-write="canWrite"
          :board-title="board?.title ?? ''"
          @show="listShow"
          @edit="listEdit"
          @open="listOpen"
          @move="listMove"
          @remove="listRemove"
          @checklist="onChecklist"
        />

        <!-- Kontrol tampilan di kanan bawah; tombol Tambah di kiri bawah untuk ponsel. -->
        <div
          v-if="state === 'ok' && !listMode"
          class="absolute right-2 bottom-2 z-20 flex flex-wrap items-center justify-end gap-1 rounded-card border border-line bg-surface p-1 shadow-menu max-md:max-w-[calc(100%-8rem)] max-md:gap-0"
        >
          <template v-if="canWrite">
            <button
              type="button"
              :class="iconBtn"
              class="border-transparent"
              aria-label="Urungkan langkah"
              title="Urungkan (Ctrl Z)"
              :disabled="!canUndo"
              @click="runStep('undo')"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
              </svg>
            </button>
            <button
              type="button"
              :class="iconBtn"
              class="border-transparent"
              aria-label="Ulangi langkah"
              title="Ulangi (Ctrl Shift Z)"
              :disabled="!canRedo"
              @click="runStep('redo')"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
              </svg>
            </button>
          </template>
          <!-- Ponsel (revisi 65 M4): pinch untuk zoom, tombolnya digabung jadi satu menu kecil supaya kontrol muat satu baris.
               Pas ke layar tetap tombol sendiri karena paling sering dipakai. -->
          <RowMenu
            v-if="phone"
            up
            :label="`Zoom ${zoomPercent}%`"
            data-testid="wb-zoom"
            :items="[
              { label: 'Perbesar', action: () => zoomBy(1.25) },
              { label: 'Perkecil', action: () => zoomBy(0.8) },
              { label: 'Kembali ke 100%', action: resetZoom },
            ]"
          >
            <span class="text-sm text-ink tabular-nums">{{ zoomPercent }}%</span>
          </RowMenu>
          <template v-else>
            <button
              type="button"
              :class="iconBtn"
              class="border-transparent"
              aria-label="Cari di papan ini"
              :title="`Cari di papan ini (${keyLabel('findInBoard')})`"
              data-testid="wb-find-open"
              @click="openFind"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
              >
                <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4" />
              </svg>
            </button>
            <button
              type="button"
              :class="iconBtn"
              class="border-transparent"
              aria-label="Pintasan keyboard"
              title="Pintasan keyboard (?)"
              data-testid="wb-help-open"
              @click="helpOpen = true"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect x="3" y="6" width="18" height="12" rx="2" />
                <path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" />
              </svg>
            </button>
            <button
              type="button"
              :class="iconBtn"
              class="border-transparent"
              aria-label="Perkecil"
              title="Perkecil (Ctrl -)"
              @click="zoomBy(0.8)"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
              >
                <path d="M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              class="inline-flex min-h-11 min-w-14 items-center justify-center rounded-card px-1 text-sm tabular-nums hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
              :aria-label="`Zoom ${zoomPercent}%, kembali ke 100%`"
              title="Kembali ke 100%"
              data-testid="wb-zoom"
              @click="resetZoom"
            >
              {{ zoomPercent }}%
            </button>
            <button
              type="button"
              :class="iconBtn"
              class="border-transparent"
              aria-label="Perbesar"
              title="Perbesar (Ctrl +)"
              @click="zoomBy(1.25)"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                class="size-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </template>
          <button
            type="button"
            :class="iconBtn"
            class="border-transparent"
            aria-label="Pas ke layar"
            title="Pas ke layar (Ctrl 0)"
            @click="fit"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
            >
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
          </button>
          <button
            type="button"
            :class="iconBtn"
            class="border-transparent max-md:hidden"
            :aria-pressed="gridOn ? 'true' : 'false'"
            aria-label="Grid dan snap"
            title="Grid dan snap (G)"
            @click="gridOn = !gridOn"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
            >
              <path d="M4 4h16v16H4zM4 12h16M12 4v16" />
            </svg>
          </button>
          <button
            type="button"
            :class="iconBtn"
            class="border-transparent max-md:hidden"
            :aria-pressed="panMode ? 'true' : 'false'"
            aria-label="Mode geser kanvas"
            title="Mode geser kanvas (tahan Spasi)"
            @click="panMode = !panMode"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path
                d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"
              />
            </svg>
          </button>
        </div>
        <button
          v-if="state === 'ok' && !listMode"
          type="button"
          class="absolute bottom-2 left-2 z-20 inline-flex min-h-11 items-center gap-1.5 rounded-card bg-accent px-4 font-medium text-on-accent shadow-menu hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark md:hidden"
          @click="sheetOpen = true"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            class="size-5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          {{ canWrite ? 'Tambah' : 'Menu papan' }}
        </button>

        <p
          v-if="uploadStatus"
          role="status"
          class="absolute top-2 right-2 z-30 max-w-[calc(100%-1rem)] rounded-card border border-line bg-surface px-3 py-2 text-sm shadow-menu"
          data-testid="wb-upload"
        >
          {{ uploadStatus }}
        </p>
        <!-- Revisi 81: di ponsel di atas bar bawah (Tambah dan zoom), di layar lebar di atas kanvas. -->
        <div
          v-if="following || leading"
          role="status"
          data-testid="wb-follow-banner"
          class="absolute right-2 bottom-16 left-2 z-30 mx-auto flex max-w-md flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3 shadow-dialog md:top-2 md:bottom-auto"
        >
          <span class="min-w-0 font-medium">
            <template v-if="following">Mengikuti {{ following.name }}</template>
            <template v-else>{{ followers }} orang mengikuti tampilanmu</template>
          </span>
          <button v-if="following" type="button" :class="btn" @click="stopFollowing">
            Berhenti mengikuti
          </button>
          <button v-else type="button" :class="btn" @click="stopLead">Selesai</button>
        </div>
        <div
          v-if="toast"
          :class="following || leading ? 'max-md:bottom-36' : ''"
          class="absolute right-2 bottom-16 left-2 z-30 mx-auto flex max-w-md flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3 shadow-dialog"
          role="status"
        >
          <span class="min-w-0">{{ toast.text }}</span>
          <div class="flex gap-2">
            <button v-if="toast.batch && canWrite" type="button" :class="btn" @click="undoDelete">
              Urungkan
            </button>
            <RouterLink
              v-if="toast.board"
              :to="{ name: 'whiteboard-board', params: { id: toast.board } }"
              :class="btn"
              @click="toast = null"
            >
              Buka papan
            </RouterLink>
            <button type="button" :class="btn" @click="toast = null">Tutup</button>
          </div>
        </div>
      </div>
    </div>

    <p :id="`${uid}-help`" class="sr-only">
      Panah: pindah antar kartu. Shift dan panah: geser kartu terpilih. Enter: ubah isi atau buka papan.
      Delete: hapus. Ctrl A: pilih semua. Ctrl Z dan Ctrl Shift Z: urungkan dan ulangi. Ctrl C, Ctrl V, Ctrl
      D: salin, tempel, duplikat. N: catatan baru. Ctrl 0: pas ke layar. Tahan Spasi untuk menggeser kanvas.
      Di kolom, Shift dan panah atas atau bawah mengubah urutan kartu. Tempel gambar atau berkas dengan Ctrl
      V. Garis, komentar, dan pindah papan ada di bar kartu terpilih. Tanda tanya: daftar pintasan lengkap.
      Ctrl F: cari di papan ini.
    </p>
    <p class="sr-only" aria-live="polite">{{ announce }}</p>

    <div
      v-if="toolGhost"
      aria-hidden="true"
      class="pointer-events-none fixed z-50 rounded-card border border-mark bg-surface px-3 py-2 text-sm font-medium shadow-drag"
      :style="toolGhost.style"
    >
      {{ toolGhost.label }}
    </div>

    <WbDivisionPicker :open="divisionPicker" @close="divisionPicker = false" />
    <BaseDialog :open="!!readCard" title="Catatan" sheet @close="readCard = null">
      <!-- 16 px tetap, bukan text-base: dasar teks desktop 15 px (DESIGN.md), lembar ini justru untuk membaca di HP. -->
      <div v-if="readCard" class="text-[16px] break-words" data-testid="wb-read">
        <WbRichText :doc="(readCard.content as NoteContent).doc" />
      </div>
      <div
        v-if="readCard && canWrite"
        class="sticky -bottom-4 -mx-5 mt-4 border-t border-line bg-surface px-5 py-3"
      >
        <button type="button" :class="btn" class="w-full justify-center" @click="editRead">
          Ubah catatan
        </button>
      </div>
    </BaseDialog>

    <!-- Ponsel: lembar pilihan alat menggantikan sidebar. -->
    <BaseDialog
      :open="sheetOpen"
      :title="canWrite ? 'Tambah ke papan' : 'Menu papan'"
      @close="sheetOpen = false"
    >
      <div class="grid grid-cols-2 gap-2 p-4">
        <template v-if="canWrite">
          <button
            v-for="t in tools"
            :key="t.kind"
            type="button"
            :class="btn"
            class="min-h-14"
            @click="onToolClick(t.kind)"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path :d="t.path" />
            </svg>
            {{ t.label }}
          </button>
        </template>
        <button type="button" :class="btn" class="col-span-2 min-h-14" @click="openExport">Ekspor</button>
        <button
          v-if="canWrite && board && !board.is_root"
          type="button"
          :class="[btn, pressed]"
          class="col-span-2 min-h-14"
          :aria-pressed="board.is_template ? 'true' : 'false'"
          @click="toggleTemplate"
        >
          Jadikan template
        </button>
        <button type="button" :class="btn" class="col-span-2 min-h-14" @click="openTrash">
          Tempat sampah
        </button>
      </div>
    </BaseDialog>

    <WbTrashPanel :open="trashOpen" @close="trashOpen = false" @restored="onRestored" />
    <WbLinkTargetDialog
      :open="linkFor !== null"
      :current="bid"
      :cards="linkCards"
      :value="offpageLink(linkForCard ?? undefined) ?? null"
      @close="linkFor = null"
      @pick="onPickLink"
    />
    <WbShapePalette :open="shapePaletteOpen" @close="shapePaletteOpen = false" @pick="addShape" />
    <WbShapeStyle
      :open="shapeStyleCard !== null"
      :content="shapeStyleCard?.kind === 'shape' ? (shapeStyleCard.content as ShapeContent) : null"
      :w="shapeStyleCard?.w ?? 0"
      :h="shapeStyleCard?.h ?? 0"
      :can-write="canWrite"
      @close="shapeStyleId = null"
      @content="onShapeStyle"
      @size="onShapeSize"
      @add-lane="shapeStyleId && addLaneTo(shapeStyleId)"
    />
    <!-- Revisi 57c: hapus cabang mind map yang punya anak. -->
    <BaseDialog :open="mindConfirm !== null" title="Hapus cabang?" @close="mindConfirm = null">
      <div v-if="mindConfirm" class="flex flex-col gap-4 px-5 py-4">
        <p>
          {{ mindConfirm.label }} punya {{ mindConfirm.count }} cabang di bawahnya. Semuanya ikut terhapus dan
          masuk Tempat sampah; Urungkan mengembalikannya.
        </p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" :class="btn" @click="mindConfirm = null">Batal</button>
          <button
            type="button"
            :class="btn"
            class="text-urgent"
            data-testid="wb-mind-delete-confirm"
            @click="
              () => {
                const c = byId.get(mindConfirm!.id)
                mindConfirm = null
                if (c) void deleteMind(c, true)
              }
            "
          >
            Hapus cabang
          </button>
        </div>
      </div>
    </BaseDialog>
    <!-- Revisi 56: hapus lane yang berisi kartu; kartunya tidak ikut terhapus. -->
    <BaseDialog :open="laneConfirm !== null" title="Hapus lane?" @close="laneConfirm = null">
      <div v-if="laneConfirm" class="flex flex-col gap-4 px-5 py-4">
        <p>
          Lane {{ laneConfirm.label }} berisi {{ laneConfirm.count }} kartu. Kartunya tidak ikut terhapus,
          hanya keluar dari lane dan tetap di posisinya.
        </p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" :class="btn" @click="laneConfirm = null">Batal</button>
          <button
            type="button"
            :class="btn"
            class="text-urgent"
            data-testid="wb-lane-delete-confirm"
            @click="(deleteLane(laneConfirm.id, laneConfirm.index, true), (laneConfirm = null))"
          >
            Hapus lane
          </button>
        </div>
      </div>
    </BaseDialog>
    <WbTemplateDialog
      :open="templateOpen"
      :current="bid"
      :busy="templateBusy"
      :error="templateError"
      @close="templateOpen = false"
      @pick="placeTemplate"
    />
    <WbContextMenu
      v-if="menu"
      :items="menu.items"
      :x="menu.x"
      :y="menu.y"
      :label="menu.label"
      @close="closeMenu"
    />
    <WbStylePanel
      :open="stylePanelOpen"
      :cards="selCards"
      :can-write="canWrite"
      @close="stylePanelOpen = false"
      @apply="applyStyle"
      @person="setPersonDisplay"
    />
    <WbTeamDialog :open="teamOpen" @close="teamOpen = false" @add="addPeople" />
    <WbImageDialog
      :mode="imageDialog?.mode ?? null"
      :card="imageCard"
      @close="imageDialog = null"
      @save="saveCrop"
    />
    <input
      ref="replaceInput"
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      :accept="acceptFiles"
      @change="onReplacePicked"
    />
    <WbExportDialog
      :open="exportOpen"
      :title="board?.title ?? 'papan'"
      :cards="shownCards"
      :connectors="connectors"
      :selected="selected"
      @close="exportOpen = false"
    />

    <input
      ref="fileInput"
      type="file"
      multiple
      :accept="acceptFiles"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onFilePicked"
    />
    <WbLinkDialog
      :open="linkOpen"
      :busy="linkBusy"
      :error="linkError"
      @close="linkOpen = false"
      @submit="submitLink"
    />
    <WbConnectorDialog
      :open="connectorIds !== null"
      :connectors="dialogConnectors"
      :name-of="cardName"
      :is-shape="(id: string) => byId.get(id)?.kind === 'shape'"
      :rows-of="
        (id: string) =>
          (byId.get(id)?.content as ShapeContent | undefined)?.shape === 'erd_table'
            ? ((byId.get(id)!.content as ShapeContent).rows ?? [])
            : null
      "
      :can-write="canWrite"
      @close="connectorIds = null"
      @update="onConnectorUpdate"
      @preset="applyPreset"
      @remove="onConnectorRemove"
      @restack="
        (id: string, k: StackKind | 'auto') => (k === 'auto' ? void setLineZ(id, null) : reorderLine(id, k))
      "
    />
    <WbMoveDialog
      :open="moveOpen"
      :current="bid"
      :moving="movingRefs"
      :busy="moveBusy"
      :error="moveError"
      @close="moveOpen = false"
      @move="moveFromDialog"
    />
    <WbCommentsPanel
      :open="commentsFor !== null"
      :board="bid"
      :card="commentsCard"
      :can-write="canWrite"
      :reload="commentsReload"
      :focus-comment="commentFocus"
      @close="((commentsFor = null), (commentFocus = ''))"
      @card="upsert([$event])"
    />

    <BaseDialog
      :open="tabPrompt !== null"
      title="Kartu ini sedang kamu edit di tab lain"
      @close="tabPrompt = null"
    >
      <div class="flex flex-col gap-4 px-5 py-4">
        <p>Teksnya ikut berubah di sini selama kamu mengetik di tab lain. Pindahkan editornya ke tab ini?</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" :class="btn" @click="tabPrompt = null">Batal</button>
          <button type="button" :class="btn" @click="editHere">Edit di sini</button>
        </div>
      </div>
    </BaseDialog>

    <BaseDialog
      :open="deletedWhileEditing !== null"
      title="Kartu ini dihapus"
      @close="deletedWhileEditing = null"
    >
      <div class="flex flex-col gap-4 px-5 py-4">
        <p>
          Kartu ini dipindah ke Tempat sampah oleh {{ deletedWhileEditing?.by }}. Ketikan terakhirmu ikut
          tersimpan.
        </p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" :class="btn" @click="deletedWhileEditing = null">Tutup</button>
          <button v-if="canWrite" type="button" :class="btn" @click="restoreFrom(deletedWhileEditing)">
            Pulihkan kartu
          </button>
        </div>
      </div>
    </BaseDialog>

    <BaseDialog :open="boardGone !== null" title="Papan ini dihapus" @close="goParent">
      <div class="flex flex-col gap-4 px-5 py-4">
        <p>Papan ini dipindah ke Tempat sampah oleh {{ boardGone?.by }}.</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" :class="btn" @click="goParent">Ke papan induk</button>
          <button v-if="canWrite" type="button" :class="btn" @click="restoreFrom(boardGone)">
            Pulihkan papan
          </button>
        </div>
      </div>
    </BaseDialog>

    <BaseDialog :open="historyOpen" title="Riwayat papan" variant="panel" @close="historyOpen = false">
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <p v-if="historyState === 'loading'" role="status" class="text-ink-muted">Memuat riwayat...</p>
        <p v-else-if="historyState === 'error'" role="alert" class="text-danger">{{ historyError }}</p>
        <p v-else-if="activity.length === 0" class="text-ink-muted">
          Belum ada riwayat. Perubahan kartu, garis, dan judul papan tercatat di sini.
        </p>
        <template v-else>
          <div v-if="historyPeople.length > 1" class="mb-4 flex flex-col gap-1">
            <label :for="`${uid}-who`" class="text-sm font-medium">Tampilkan perubahan dari</label>
            <select
              :id="`${uid}-who`"
              v-model.number="historyWho"
              class="min-h-11 rounded-card border border-line bg-surface px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
              data-testid="wb-history-who"
            >
              <option :value="0">Semua orang</option>
              <option v-for="p in historyPeople" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </div>
          <p
            v-if="historyNote"
            :role="historyNote.bad ? 'alert' : 'status'"
            class="mb-3"
            :class="historyNote.bad ? 'text-danger' : 'text-ink'"
            data-testid="wb-history-note"
          >
            {{ historyNote.text }}
          </p>
          <p v-if="historyDays.length === 0" class="text-ink-muted">Orang ini belum mengubah papan.</p>
          <section v-for="d in historyDays" :key="d.day" class="mb-4 last:mb-0">
            <h3 class="mb-2 text-sm font-semibold text-ink-muted">{{ d.label }}</h3>
            <ol class="flex flex-col gap-3">
              <li
                v-for="a in d.items"
                :key="a.id"
                class="border-b border-line pb-3 last:border-b-0"
                data-testid="wb-history-item"
              >
                <p>
                  <span class="font-semibold">{{ a.user_name }}</span> {{ activityText(a) }}
                </p>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <time :datetime="a.updated_at" class="text-sm text-ink-muted">{{
                    formatDateTime(a.updated_at)
                  }}</time>
                  <button
                    v-if="a.entity_id && byId.has(a.entity_id)"
                    type="button"
                    class="min-h-11 text-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
                    @click="historyShow(a.entity_id)"
                  >
                    Tampilkan kartu
                  </button>
                  <button
                    v-if="canWrite && historyBatch(a)"
                    type="button"
                    class="min-h-11 text-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark disabled:opacity-60"
                    :disabled="!!historyBusy"
                    @click="historyRestore(historyBatch(a))"
                  >
                    {{ historyBusy === historyBatch(a) ? 'Memulihkan...' : 'Pulihkan' }}
                  </button>
                </div>
              </li>
            </ol>
          </section>
        </template>
      </div>
    </BaseDialog>

    <BaseDialog :open="helpOpen" title="Pintasan keyboard" variant="panel" @close="helpOpen = false">
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4" data-testid="wb-help">
        <p class="mb-4 text-sm text-ink-muted">
          Berlaku saat fokus di kanvas. Di Mac, Ctrl bisa diganti Command.
        </p>
        <section v-for="sec in HELP" :key="sec.title" class="mb-5 last:mb-0">
          <h3 class="mb-2 font-semibold">{{ sec.title }}</h3>
          <dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5">
            <template v-for="r in sec.rows" :key="sec.title + r.keys + r.text">
              <dt class="min-w-0 break-words">{{ r.text }}</dt>
              <dd class="text-right">
                <kbd
                  class="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-sm whitespace-nowrap"
                  >{{ r.keys }}</kbd
                >
              </dd>
            </template>
          </dl>
        </section>
      </div>
    </BaseDialog>
  </div>
</template>

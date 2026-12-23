// Pintasan keyboard Whiteboard revisi 50: satu tabel untuk menu klik kanan (teks pintasan) dan penangan keyboard
// kanvas. Dicocokkan lewat KeyboardEvent.code (tombol fisik), jadi Shift+2 dan Alt+Shift+huruf tetap terbaca walau
// karakter yang dihasilkan berbeda per tata letak keyboard. Pintasan yang sudah ada sebelum revisi 50 (Ctrl+C,
// Ctrl+D, Ctrl+Z, Ctrl+A, Ctrl+0, N, G, Delete) tetap ditangani penangan lama; di sini hanya teksnya untuk menu.

export type Combo = { ctrl?: boolean; alt?: boolean; shift?: boolean; code: string }

export const SHORTCUTS = {
  cut: { ctrl: true, code: 'KeyX' },
  copy: { ctrl: true, code: 'KeyC' },
  paste: { ctrl: true, code: 'KeyV' },
  duplicate: { ctrl: true, code: 'KeyD' },
  remove: { code: 'Delete' },
  copyStyle: { ctrl: true, alt: true, code: 'KeyC' },
  pasteStyle: { ctrl: true, alt: true, code: 'KeyV' },
  stylePanel: { ctrl: true, alt: true, code: 'KeyS' },
  group: { ctrl: true, code: 'KeyG' },
  ungroup: { ctrl: true, shift: true, code: 'KeyG' },
  lock: { ctrl: true, alt: true, code: 'KeyL' },
  front: { ctrl: true, shift: true, code: 'BracketRight' },
  forward: { ctrl: true, code: 'BracketRight' },
  backward: { ctrl: true, code: 'BracketLeft' },
  back: { ctrl: true, shift: true, code: 'BracketLeft' },
  alignLeft: { alt: true, shift: true, code: 'KeyA' },
  alignHCenter: { alt: true, shift: true, code: 'KeyH' },
  alignRight: { alt: true, shift: true, code: 'KeyD' },
  alignTop: { alt: true, shift: true, code: 'KeyW' },
  alignVCenter: { alt: true, shift: true, code: 'KeyV' },
  alignBottom: { alt: true, shift: true, code: 'KeyS' },
  spreadH: { alt: true, shift: true, code: 'KeyX' },
  spreadV: { alt: true, shift: true, code: 'KeyY' },
  sameWidth: { alt: true, shift: true, code: 'Digit1' },
  sameHeight: { alt: true, shift: true, code: 'Digit2' },
  sameSize: { alt: true, shift: true, code: 'Digit3' },
  tidy: { alt: true, shift: true, code: 'KeyG' },
  rotate90: { shift: true, code: 'KeyR' },
  flipH: { shift: true, code: 'KeyH' },
  flipV: { shift: true, code: 'KeyV' },
  connect: { alt: true, shift: true, code: 'KeyK' },
  // Revisi 57d1: tambah bentuk tersambung (ditangani penangan Ctrl lama di kanvas).
  quickAdd: { ctrl: true, code: 'Enter' },
  newBoard: { alt: true, shift: true, code: 'KeyB' },
  moveBoard: { alt: true, shift: true, code: 'KeyM' },
  comments: { ctrl: true, alt: true, code: 'KeyM' },
  copyLink: { alt: true, shift: true, code: 'KeyU' },
  exportSel: { alt: true, shift: true, code: 'KeyE' },
  zoomSel: { shift: true, code: 'Digit2' },
  sameKind: { alt: true, shift: true, code: 'KeyJ' },
  replaceFile: { alt: true, shift: true, code: 'KeyI' },
  crop: { alt: true, shift: true, code: 'KeyC' },
  frame: { alt: true, shift: true, code: 'KeyZ' },
  viewFull: { alt: true, shift: true, code: 'KeyO' },
  download: { alt: true, shift: true, code: 'KeyN' },
  addNote: { code: 'KeyN' },
  addHeading: { code: 'KeyJ' },
  addChecklist: { code: 'KeyC' },
  addTable: { code: 'KeyT' },
  addShape: { code: 'KeyB' },
  selectAll: { ctrl: true, code: 'KeyA' },
  fit: { ctrl: true, code: 'Digit0' },
  grid: { code: 'KeyG' },
  snap: { shift: true, code: 'KeyG' },
  undo: { ctrl: true, code: 'KeyZ' },
  redo: { ctrl: true, code: 'KeyY' },
  // Revisi 80 O4: cari di papan yang sedang dibuka. Hanya saat fokus di kanvas, jadi Ctrl+F di luar kanvas tetap
  // pencarian bawaan browser.
  findInBoard: { ctrl: true, code: 'KeyF' },
  // Revisi 81: ajak semua orang di papan ini ke tampilanku; tekan lagi untuk selesai.
  followMe: { alt: true, shift: true, code: 'KeyF' },
} satisfies Record<string, Combo>

export type ShortcutId = keyof typeof SHORTCUTS

const KEY_NAMES: Record<string, string> = {
  BracketRight: ']',
  BracketLeft: '[',
  Delete: 'Delete',
}

// label: teks pintasan untuk menu dan tooltip, mis. "Ctrl+Alt+C".
export function label(id: ShortcutId): string {
  const c: Combo = SHORTCUTS[id]
  const key = KEY_NAMES[c.code] ?? c.code.replace(/^Key|^Digit/, '')
  return [c.ctrl && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', key].filter(Boolean).join('+')
}

type KeyLike = { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; code: string }

export function matches(e: KeyLike, id: ShortcutId): boolean {
  const c: Combo = SHORTCUTS[id]
  return (
    e.code === c.code &&
    (e.ctrlKey || e.metaKey) === !!c.ctrl &&
    e.altKey === !!c.alt &&
    e.shiftKey === !!c.shift
  )
}

// find: pintasan revisi 50 yang cocok dengan tombol ini, dari daftar yang diizinkan penangan.
export function find(e: KeyLike, ids: readonly ShortcutId[]): ShortcutId | null {
  return ids.find((id) => matches(e, id)) ?? null
}

// Daftar pintasan (revisi 80 O4, tombol ?). TEXT wajib lengkap untuk setiap ShortcutId, jadi pintasan baru tidak bisa
// lupa masuk daftar; test memastikan setiap id muncul tepat sekali di HELP.
const TEXT: Record<ShortcutId, string> = {
  cut: 'Potong',
  copy: 'Salin, juga ke papan lain',
  paste: 'Tempel',
  duplicate: 'Duplikat',
  remove: 'Hapus ke Tempat sampah',
  copyStyle: 'Salin gaya',
  pasteStyle: 'Tempel gaya',
  stylePanel: 'Panel gaya',
  group: 'Kelompokkan',
  ungroup: 'Pisahkan kelompok',
  lock: 'Kunci atau buka kunci posisi',
  front: 'Paling depan',
  forward: 'Maju satu lapis',
  backward: 'Mundur satu lapis',
  back: 'Paling belakang',
  alignLeft: 'Rata kiri',
  alignHCenter: 'Rata tengah mendatar',
  alignRight: 'Rata kanan',
  alignTop: 'Rata atas',
  alignVCenter: 'Rata tengah tegak',
  alignBottom: 'Rata bawah',
  spreadH: 'Sebar mendatar (jarak sama)',
  spreadV: 'Sebar tegak (jarak sama)',
  sameWidth: 'Samakan lebar',
  sameHeight: 'Samakan tinggi',
  sameSize: 'Samakan ukuran',
  tidy: 'Rapikan jadi grid',
  rotate90: 'Putar 90 derajat',
  flipH: 'Balik mendatar',
  flipV: 'Balik tegak',
  connect: 'Hubungkan berurutan dengan garis',
  quickAdd: 'Tambah bentuk tersambung',
  newBoard: 'Jadikan papan baru',
  moveBoard: 'Pindahkan ke papan lain',
  comments: 'Komentar kartu',
  copyLink: 'Salin tautan kartu',
  exportSel: 'Ekspor pilihan',
  zoomSel: 'Zoom ke pilihan',
  sameKind: 'Pilih semua yang sejenis',
  replaceFile: 'Ganti berkas',
  crop: 'Pangkas gambar',
  frame: 'Bingkai gambar',
  viewFull: 'Lihat gambar penuh',
  download: 'Unduh berkas asli',
  addNote: 'Catatan baru',
  addHeading: 'Judul baru',
  addChecklist: 'Checklist baru',
  addTable: 'Tabel baru',
  addShape: 'Bentuk baru',
  selectAll: 'Pilih semua',
  fit: 'Pas ke layar',
  grid: 'Tampilkan atau sembunyikan grid',
  snap: 'Tempel ke grid',
  undo: 'Urungkan',
  redo: 'Ulangi (juga Ctrl+Shift+Z)',
  findInBoard: 'Cari di papan ini',
  followMe: 'Ajak semua orang ke tampilanku, atau selesai mengajak',
}

export type HelpRow = { keys: string; text: string }
type Row = ShortcutId | HelpRow

// Tombol tanpa id di tabel SHORTCUTS (penangan lama, mind map, navigasi) ditulis langsung sebagai HelpRow.
const SECTIONS: { title: string; rows: Row[] }[] = [
  {
    title: 'Umum',
    rows: [
      { keys: '?', text: 'Daftar pintasan ini' },
      'findInBoard',
      'undo',
      'redo',
      'selectAll',
      { keys: 'Escape', text: 'Batalkan pilihan, keluar dari kelompok' },
      { keys: 'Shift+F10', text: 'Menu kartu terpilih' },
    ],
  },
  {
    title: 'Tambah',
    rows: ['addNote', 'addHeading', 'addChecklist', 'addTable', 'addShape', 'quickAdd', 'newBoard'],
  },
  {
    title: 'Pindah dan tampilan',
    rows: [
      { keys: 'Panah', text: 'Pindah fokus ke kartu terdekat' },
      { keys: 'Home / End', text: 'Kartu pertama / terakhir' },
      { keys: 'Enter', text: 'Ubah isi atau buka papan' },
      { keys: 'F2', text: 'Ubah isi kartu bertaut' },
      { keys: 'Tahan Spasi', text: 'Geser kanvas dengan seret' },
      { keys: 'Ctrl+= / Ctrl+-', text: 'Perbesar / perkecil' },
      'fit',
      'zoomSel',
      'followMe',
      'grid',
      'snap',
    ],
  },
  {
    title: 'Kartu terpilih',
    rows: [
      'cut',
      'copy',
      'paste',
      'duplicate',
      'remove',
      { keys: 'Shift+Panah', text: 'Geser 8 px (dengan Ctrl: 64 px)' },
      'copyStyle',
      'pasteStyle',
      'stylePanel',
      'group',
      'ungroup',
      'lock',
      'sameKind',
      'comments',
      'copyLink',
      'exportSel',
      'moveBoard',
    ],
  },
  { title: 'Urutan tumpuk', rows: ['front', 'forward', 'backward', 'back'] },
  {
    title: 'Sejajar dan jarak',
    rows: [
      'alignLeft',
      'alignHCenter',
      'alignRight',
      'alignTop',
      'alignVCenter',
      'alignBottom',
      'spreadH',
      'spreadV',
      'sameWidth',
      'sameHeight',
      'sameSize',
      'tidy',
      'connect',
    ],
  },
  {
    title: 'Bentuk dan gambar',
    rows: ['rotate90', 'flipH', 'flipV', 'replaceFile', 'crop', 'frame', 'viewFull', 'download'],
  },
  {
    title: 'Mind map (satu simpul terpilih)',
    rows: [
      { keys: 'Tab', text: 'Tambah anak' },
      { keys: 'Enter', text: 'Tambah saudara' },
      { keys: 'F2', text: 'Ubah teks simpul' },
      { keys: 'Delete', text: 'Hapus simpul' },
    ],
  },
]

export const HELP: { title: string; rows: HelpRow[] }[] = SECTIONS.map((s) => ({
  title: s.title,
  rows: s.rows.map((r) => (typeof r === 'string' ? { keys: label(r), text: TEXT[r] } : r)),
}))

// helpIds: id pintasan yang masuk daftar, untuk test kelengkapan.
export const helpIds: ShortcutId[] = SECTIONS.flatMap((s) =>
  s.rows.filter((r): r is ShortcutId => typeof r === 'string'),
)

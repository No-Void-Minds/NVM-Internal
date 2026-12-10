// Keyboard layar sentuh (revisi 65 M1, docs/mobile.md bagian 6).
// Chrome Android membaca interactive-widget=resizes-content di index.html: layout ikut mengecil, jadi --kb tetap 0.
// Safari iOS tidak: keyboard menutup bagian bawah tanpa mengecilkan layout. --kb berisi tinggi yang tertutup itu, dan
// dialog memakainya sebagai jarak bawah (style.css), jadi tombol Simpan tetap di atas keyboard.
// data-keyboard di <html> menyembunyikan bar bawah dan aksi utama yang menempel selama keyboard terbuka, karena
// keduanya ikut naik di atas keyboard dan memakan sisa layar yang sudah sempit.

const editable = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLInputElement &&
      !['checkbox', 'radio', 'range', 'color', 'file', 'button', 'submit', 'reset', 'image'].includes(
        el.type,
      )))

let installed = false

export function installKeyboard() {
  const vv = window.visualViewport
  if (installed || !vv) return
  installed = true
  const root = document.documentElement
  // Tinggi layout terbesar per orientasi. Di Chrome Android keyboard mengecilkan innerHeight, jadi keyboard terbuka
  // terbaca dari selisih terhadap angka ini.
  let full = window.innerHeight
  let wasOpen = false

  function update() {
    full = Math.max(full, window.innerHeight)
    const covered = Math.max(0, Math.round(window.innerHeight - vv!.height - vv!.offsetTop))
    root.style.setProperty('--kb', `${covered}px`)
    // 120 px: bar alamat yang muncul dan hilang saat menggulir (sekitar 56 px) tidak terhitung sebagai keyboard.
    const open = editable(document.activeElement) && (covered > 120 || full - window.innerHeight > 120)
    root.toggleAttribute('data-keyboard', open)
    // Isian yang difokuskan ke tengah area terlihat, sekali setiap keyboard muncul.
    if (open && !wasOpen) {
      requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'center' }))
    }
    wasOpen = open
  }

  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  window.addEventListener('resize', update)
  window.addEventListener('orientationchange', () => {
    full = 0
    requestAnimationFrame(update)
  })
  document.addEventListener('focusin', update)
  document.addEventListener('focusout', () => requestAnimationFrame(update))
  update()
}

// Dipasang sinkron di <head> sebelum halaman digambar, supaya pengguna mode gelap tidak melihat kilatan terang.
// Pilihan tersimpan per browser; bila belum memilih, mengikuti pengaturan sistem operasi.
;(function () {
  var tema = null
  try {
    tema = localStorage.getItem('nvm-tema')
  } catch {
    // Penyimpanan bisa diblokir (mode privat, kebijakan browser): pakai pengaturan sistem.
  }
  if (tema !== 'terang' && tema !== 'gelap') {
    tema = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'gelap' : 'terang'
  }
  document.documentElement.setAttribute('data-theme', tema)
  // Bar status ponsel mengikuti mode yang dipakai, bukan media query sistem (revisi 65 M1). Warna = token surface.
  var metas = document.querySelectorAll('meta[name="theme-color"]')
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', tema === 'gelap' ? '#0d0f12' : '#ffffff')
})()

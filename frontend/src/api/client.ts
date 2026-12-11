// Revisi 68: no_access membawa jenis dan divisi (popup minta akses) atau home (papan divisi, pengalihan Hub).
export type NoAccessInfo = { kind?: string; division?: { id: number; name: string } | null; home?: string }

type ApiErrorBody = {
  error?: { code?: string; message?: string; field?: string; by?: string } & NoAccessInfo
}

// Revisi 47: id acak per tab, dikirim di setiap permintaan. Event papan realtime membawanya kembali, jadi tab yang
// mengubah task tidak memberi tahu dirinya sendiri bahwa task itu baru diubah. Bukan penanda keamanan.
export const tabId: string =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
export const TAB_HEADER = 'X-Tab-Id'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfterSeconds: number | null
  // Diisi backend bila galat milik satu kolom form, mis. "name" atau "job_title".
  readonly field: string | null
  // Nama orang yang lebih dulu mengubah task, pada 409 versi basi (revisi 47); "kamu" bila dari tab lain sendiri.
  readonly by: string | null
  readonly noAccess: NoAccessInfo | null

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterSeconds: number | null = null,
    field: string | null = null,
    by: string | null = null,
    noAccess: NoAccessInfo | null = null,
  ) {
    super(message)
    this.noAccess = noAccess
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.retryAfterSeconds = retryAfterSeconds
    this.field = field
    this.by = by
  }
}

let unauthorizedHandler: (() => void) | null = null

// Dipasang oleh router supaya modul ini tidak mengimpor router secara langsung (menghindari import melingkar).
export function setUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler
}

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', [TAB_HEADER]: tabId }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(0, 'network', 'Tidak bisa terhubung. Periksa koneksi ke jaringan kantor.')
  }

  if (res.status === 204) return undefined as T

  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const detail = (data as ApiErrorBody | null)?.error
    // Tanpa body JSON berarti backend tidak menjawab sama sekali, mis. proxy Vite atau Nginx gagal meneruskan.
    if (!detail?.code) {
      throw new ApiError(res.status, 'backend_unreachable', 'Server aplikasi tidak merespons.')
    }
    const retry = Number(res.headers.get('Retry-After'))
    if (res.status === 401) unauthorizedHandler?.()
    throw new ApiError(
      res.status,
      detail.code,
      detail.message ?? 'Terjadi kesalahan. Coba lagi.',
      Number.isFinite(retry) && retry > 0 ? retry : null,
      detail.field ?? null,
      detail.by ?? null,
      detail.code === 'no_access'
        ? { kind: detail.kind, division: detail.division, home: detail.home }
        : null,
    )
  }
  return data as T
}

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>('GET', path, undefined, signal)
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return request<T>('POST', path, body)
}

export function apiPut<T>(path: string, body?: unknown): Promise<T> {
  return request<T>('PUT', path, body)
}

// Dipakai unggahan berkas, yang memakai XMLHttpRequest supaya progresnya terbaca, bukan request().
export function notifyUnauthorized() {
  unauthorizedHandler?.()
}

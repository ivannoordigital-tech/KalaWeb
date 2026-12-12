import { Articles } from '../collections/Articles'

let passed = 0
let failed = 0

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++
    console.log(`  \u2713 ${msg}`)
  } else {
    failed++
    console.log(`  \u2717 ${msg}`)
  }
}

const logger = { warn: () => {}, error: () => {} }

function mockReq(role: string, query: Record<string, string> = {}) {
  return {
    user: { id: 99, email: `${role}@kala.test`, role },
    query,
    payload: { logger },
  } as any
}

async function run() {
  console.log('--- P0-2b: Guard publish akun otomasi (Articles hooks) ---')
  const bc = (Articles.hooks?.beforeChange?.[0] ?? null) as any
  const bd = (Articles.hooks?.beforeDelete?.[0] ?? null) as any
  assert(typeof bc === 'function', 'Articles.beforeChange terpasang')
  assert(typeof bd === 'function', 'Articles.beforeDelete terpasang (P0-2b)')
  if (!bc || !bd) return

  let err1: any = null
  try {
    await bc({ data: { _status: 'published' }, req: mockReq('automation'), operation: 'create', originalDoc: undefined })
  } catch (e: any) { err1 = e }
  assert(err1 && err1.status === 403, 'automation _status=published DITOLAK 403')

  let err2: any = null
  try {
    await bc({ data: { _status: 'draft', title: 'uji' }, req: mockReq('automation'), operation: 'create', originalDoc: undefined })
  } catch (e: any) { err2 = e }
  assert(!err2, 'automation simpan draf DIIZINKAN' + (err2 ? ' (err: ' + err2.message + ')' : ''))

  let err3: any = null
  try {
    await bc({ data: { title: 'ubah' }, req: mockReq('automation'), operation: 'update', originalDoc: { _status: 'published', updatedAt: new Date().toISOString() } })
  } catch (e: any) { err3 = e }
  assert(err3 && err3.status === 403, 'automation edit terbit tanpa ?draft=true DITOLAK 403')

  let err4: any = null
  try {
    await bc({ data: { title: 'ubah' }, req: mockReq('automation', { draft: 'true' }), operation: 'update', originalDoc: { _status: 'published', updatedAt: new Date().toISOString() } })
  } catch (e: any) { err4 = e }
  assert(!err4, 'automation edit sebagai draf (?draft=true) DIIZINKAN' + (err4 ? ' (err: ' + err4.message + ')' : ''))

  let err5: any = null
  try {
    await bc({ data: { _status: 'published' }, req: mockReq('operator'), operation: 'create', originalDoc: undefined })
  } catch (e: any) { err5 = e }
  assert(!err5 || err5.status !== 403, 'operator publish TIDAK diblok guard P0-2b')

  let err6: any = null
  try { await bd({ req: mockReq('automation') }) } catch (e: any) { err6 = e }
  assert(err6 && err6.status === 403, 'automation DELETE DITOLAK 403')

  let err7: any = null
  try { await bd({ req: mockReq('operator') }) } catch (e: any) { err7 = e }
  assert(!err7, 'operator DELETE DIIZINKAN')
}

run()
  .catch((e) => { console.error(e); failed++ })
  .finally(() => {
    console.log(`\nSelesai: ${passed} lolos, ${failed} gagal`)
    if (failed > 0) process.exit(1)
  })

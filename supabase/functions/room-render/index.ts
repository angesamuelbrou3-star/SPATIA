import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

const model = '@cf/black-forest-labs/flux-2-klein-4b'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (code: string, status = 200) => Response.json({ code }, { status, headers: cors })
const env = (key: string) => Deno.env.get(key)?.trim() ?? ''
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

async function generate(account: string, token: string, prompt: string, image: Blob, width: number, height: number) {
  const form = new FormData()
  form.set('prompt', prompt)
  form.set('input_image_0', image, 'room.png')
  form.set('width', String(width))
  form.set('height', String(height))
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form,
    signal: AbortSignal.timeout(85000), redirect: 'error',
  })
  if (!response.ok) throw new Error(response.status === 429 ? 'quota' : [401,403].includes(response.status) ? 'credentials' : 'provider')
  const content = await response.json()
  const encoded = content.result?.image ?? content.image
  if (typeof encoded !== 'string') throw new Error('provider')
  const bytes = Uint8Array.from(atob(encoded.replace(/^data:image\/\w+;base64,/,'')), c => c.charCodeAt(0))
  const type = bytes[0] === 137 ? 'image/png' : bytes[0] === 255 ? 'image/jpeg' : bytes[0] === 82 ? 'image/webp' : ''
  if (!type || bytes.length > 8388608) throw new Error('provider')
  return new Blob([bytes], { type })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply('method',405)
  const account = env('CLOUDFLARE_ACCOUNT_ID')
  const token = env('CLOUDFLARE_API_TOKEN')
  const configured = /^[a-f0-9]{32}$/i.test(account) && !!token
  if (new URL(req.url).searchParams.has('health')) return reply(configured ? 'configured' : 'not_configured')
  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return reply('auth',401)
  const url = env('SUPABASE_URL')
  const user = createClient(url, env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } } })
  const { data: { user: actor } } = await user.auth.getUser(auth.slice(7))
  if (!actor) return reply('auth',401)
  if (!configured) return reply('not_configured',503)
  if (Number(req.headers.get('content-length')) > 1200000) return reply('size',413)
  const body = await req.formData().catch(() => null)
  const id = String(body?.get('project'))
  const photo = String(body?.get('photo'))
  const style = String(body?.get('style'))
  const revision = Number(body?.get('revision'))
  const brief = Number(body?.get('brief'))
  const image = body?.get('image')
  if (!uuid.test(id) || !uuid.test(photo) || style !== 'scene' || body?.get('consent') !== 'yes' ||
      !Number.isSafeInteger(revision) || !Number.isSafeInteger(brief) ||
      !(image instanceof File) || image.type !== 'image/png' || image.size < 32 || image.size > 1100000) return reply('input',400)
  const header = new DataView(await image.slice(0,24).arrayBuffer())
  const w = header.getUint32(16), h = header.getUint32(20)
  if (header.getUint32(0) !== 0x89504e47 || !w || !h || Math.max(w,h) >= 512) return reply('input',400)
  const [{ data: project }, { data: version }, source] = await Promise.all([
    user.from('projects').select('room,notes').eq('id',id).eq('owner_id',actor.id).eq('revision',brief).eq('archived',false).maybeSingle(),
    user.from('scene_versions').select('scene').eq('project_id',id).eq('revision',revision).maybeSingle(),
    user.storage.from('room-photos').info(`${id}/${photo}.webp`),
  ])
  if (!project || !version || source.error || !source.data) return reply('missing',404)
  const s = version.scene
  if (s.confirmed !== true || !Array.isArray(s.items) || s.items.length > 60 ||
      ![s.width,s.depth,s.height].every(v => Number.isFinite(v) && v > 0 && v <= 30) ||
      !Number.isFinite(s.budget) || s.budget < 0) return reply('scene',422)
  const d = s.direction
  if (d && ![d.name,d.description,d.prompt].every(v => typeof v === 'string')) return reply('scene',422)
  const layout = s.items.map((i: Record<string,unknown>) => [i?.kind,i?.x,i?.z,i?.width,i?.depth,i?.height,i?.turn,i?.color])
  const base = `Photorealistic redesign of image 0. Keep camera, walls, doors, windows and proportions. No text or people. ${project.room} ${s.width}x${s.depth}x${s.height}m, EUR ${s.budget}. Walls ${s.wall}, floor ${s.floor}. Furniture [type,x,z,w,d,h,quarter turns,color] in metres from back left: ${JSON.stringify(layout)}. This layout overrides all styling suggestions. `
  const look = d ? `${d.name}: ${d.description}. Brief: ${d.prompt}` : project.notes
  if (base.length > 3400) return reply('input',400)
  const prompt = base + String(look || '').slice(0,4000-base.length)
  const scale = 1024 / Math.max(w,h)
  const width = Math.max(256,32*Math.round(w*scale/32)), height = Math.max(256,32*Math.round(h*scale/32))
  const db = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'))
  const { data: job, error } = await db.from('ai_renders').insert({
    project_id:id, revision, brief_revision:brief, photo, style, model,
    parameters:{width,height,input_width:w,input_height:h,steps:4,prompt_version:2,direction:d?.name ?? null},
    estimated_neurons:104.2 + 21.48*w*h/1048576,
  }).select('id').single()
  if (error || !job) {
    if (error?.code === '23505') return reply('exists',409)
    if (error?.message.includes('daily_limit')) return reply('quota',429)
    return reply('reservation',409)
  }
  const start = Date.now()
  let failure: string | null = null
  try {
    const result = await generate(account,token,prompt,image,width,height)
    const upload = await db.storage.from('ai-renders').upload(`${id}/${job.id}`, result, {contentType:result.type})
    if (upload.error) failure = 'storage'
  } catch (err) {
    failure = err instanceof Error && ['quota','credentials','provider'].includes(err.message) ? err.message : 'unknown'
  }
  const update = await db.from('ai_renders').update({
    state:failure ? 'failed' : 'ready', failure, duration_ms:Date.now()-start,
  }).eq('id',job.id)
  if (update.error) return reply('unknown',503)
  return failure ? reply(failure,502) : reply('ready')
})

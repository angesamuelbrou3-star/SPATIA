import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function login(page: Page) {
  const user = { id: 'fixture', email: 'test@example.org', user_metadata: {}, app_metadata: {} }
  let writes = 0
  await page.route('https://spatia.test/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    switch (url.pathname) {
      case '/auth/v1/token':
        return route.fulfill({ json: { user, access_token: 'fixture', refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer' } })
      case '/auth/v1/user':
        return route.fulfill({ json: user })
      case '/auth/v1/logout':
        return route.fulfill({ status: 204 })
      case '/rest/v1/projects':
        if (request.method() === 'PATCH') {
          expect(url.searchParams.get('revision')).toBe('eq.2')
          writes++
          return route.fulfill({ json: [] })
        }
        return route.fulfill({ json: [{
          id: 'remote', title: 'Projet distant', room: 'Bureau', notes: '', revision: 2,
          archived: false, updated_at: '2026-12-24T12:00:00Z',
        }] })
      case '/rest/v1/project_versions':
        return route.fulfill({ json: [{ revision: 1, title: 'Ancien titre', saved_at: '2026-12-24T11:00:00Z' }] })
      default:
        return route.abort()
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByLabel('Adresse e-mail').fill(user.email)
  await page.getByLabel('Mot de passe').fill('test uniquement')
  await page.getByRole('button', { name: 'Connexion' }).click()
  await expect(page.getByText('Espace privé', { exact: true })).toBeVisible()
  return () => writes
}

test('Qwen : dicter, corriger et ouvrir un plan sans modélisation initiale', async ({ page }) => {
  await page.addInitScript(() => {
    class Micro {
      onresult!: (event: unknown) => void
      onend!: () => void
      start() {
        this.onresult({ resultIndex:0, results:[{isFinal:true, 0:{transcript:'un bureau calme'}}] })
      }
      stop() { this.onend() }
    }
    Object.defineProperty(window,'SpeechRecognition',{value:Micro})
  })
  await login(page)
  await page.route('https://spatia.test/rest/v1/scene_versions**', route => route.fulfill({json:[]}))
  await page.route('https://spatia.test/rest/v1/design_plans**', route => route.fulfill({json:[]}))
  await page.route('https://spatia.test/storage/v1/**', route => route.fulfill({json:[]}))
  let requests = 0
  await page.route('https://spatia.test/functions/v1/room-plan', route => {
    const body = route.request().postDataJSON()
    expect(body.prompt).toBe(requests === 1 ? 'un bureau calme à 200 € en chêne' : 'un bureau calme à 200 €')
    expect(body.count).toBe([5,1,2][requests])
    const context = JSON.parse(body.context)
    if (requests === 1) expect(context.refine.name).toBe('Lecture')
    if (requests === 2) expect(context.avoid).toEqual(['Lecture'])
    expect(body.consent).toBe(true)
    expect(body.image).toBeUndefined()
    expect(body.audio).toBeUndefined()
    requests++
    return route.fulfill({json:{code:'ready',result:{budget:200,plans:['Lecture','Création','Travail','Clarté','Bois'].slice(0,body.count).map(name => ({
      name, description:'Plan proposé', wall:'#ddeeff',floor:'#cc8855',items:[['desk',.5,.5,0,'#994422']],
    }))}}})
  })
  await page.getByText('Décrire mon projet',{exact:true}).click()
  const send = page.getByRole('button',{name:/Créer \d plans? avec Qwen/})
  await page.getByText('Dicter ma demande').click()
  await expect(page.getByLabel('Votre demande')).toHaveValue('un bureau calme')
  await page.getByText('Arrêter la dictée').click()
  await page.getByLabel('Votre demande').fill('un bureau calme à 200 €')
  await expect(send).toBeDisabled()
  expect(requests).toBe(0)
  await page.getByLabel(/J’accepte/).check()
  await page.getByLabel('Nombre de plans').selectOption('5')
  await expect(send).toBeDisabled()
  await page.getByLabel(/J’accepte/).check()
  await send.click()
  const apply = page.getByRole('button',{name:'Ouvrir en 3D'})
  await expect(apply).toHaveCount(5)
  await page.getByText('Affiner cette piste').first().click()
  await page.getByLabel('Votre demande').fill('un bureau calme à 200 € en chêne')
  await page.getByLabel(/J’accepte/).check()
  await send.click()
  await expect(apply).toHaveCount(1)
  await page.getByText('Demander d’autres variantes').click()
  await page.getByLabel('Nombre de plans').selectOption('2')
  await page.getByLabel('Votre demande').fill('un bureau calme à 200 €')
  await page.getByLabel(/J’accepte/).check()
  await send.click()
  await expect(apply).toHaveCount(2)
  await apply.first().click()
  await expect(page.getByLabel('Budget mobilier')).toHaveValue('200')
  await expect(page.getByLabel('Objet sélectionné')).toContainText('Bureau')
  await expect(page.getByLabel('J’ai vérifié les dimensions')).not.toBeChecked()
  expect(requests).toBe(3)
})

test('masque les projets après déconnexion et refuse une modification obsolète', async ({ page }) => {
  const writes = await login(page)
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByText('Projet distant').click()
  await page.getByText('Historique du projet').click()
  await expect(page.getByText(/Ancien titre/)).toBeVisible()
  await page.getByLabel('Nom du projet').fill('Conflit')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('alert')).toContainText('modifié ailleurs')
  await page.getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('button', { name: 'Mon profil' }).click()
  await page.getByText('Se déconnecter').click()
  await expect(page.getByRole('button', { name: 'Commencer un projet' })).toBeVisible()
  await expect(page.getByText('Projet distant')).toHaveCount(0)
  expect(writes()).toBe(1)
})

test('importe une photo, la retrouve après fermeture et la supprime', async ({ page }) => {
  await login(page)
  const png = await page.locator('.hero').screenshot()
  let name = ''
  await page.route('https://spatia.test/storage/v1/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/list/room-photos')) {
      expect(request.postDataJSON().prefix).toMatch(/^remote\/?$/)
      return route.fulfill({ json: name ? [{ name, id: 'photo' }] : [] })
    }
    if (request.method() === 'DELETE') {
      expect(request.postDataJSON().prefixes).toEqual([`remote/${name}`])
      name = ''
      return route.fulfill({ json: [{ id: 'photo' }] })
    }
    if (request.method() === 'POST') {
      expect(path).toMatch(/room-photos\/remote\/[a-f0-9-]+\.webp$/)
      expect(request.postDataBuffer()?.includes('WEBP')).toBe(true)
      name = path.split('/').pop()!
      return route.fulfill({ json: { Key: `room-photos/remote/${name}` } })
    }
    return route.fulfill({ body: png, contentType: 'image/png' })
  })
  const open = page.getByRole('button', { name: 'Photos' })
  await open.click()
  const input = page.getByLabel(/Ajouter une photo/)
  await expect(input).toBeEnabled()
  await input.setInputFiles({ name: 'invalide.png', mimeType: 'image/png', buffer: Buffer.from('x') })
  await expect(page.getByRole('alert')).toContainText('illisible')
  await input.setInputFiles({ name: 'salon.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByAltText(/Vue 1/)).toBeVisible()
  await page.getByRole('button', { name: 'Fermer' }).click()
  await open.click()
  await expect(page.getByAltText(/Vue 1/)).toBeVisible()
  await page.route('https://spatia.test/rest/v1/scene_versions**', route => route.fulfill({json:[]}))
  await page.route('http://127.0.0.1:8017/v1/analysis', route => route.fulfill({json:{
    objects: [{kind:'chair',score:.93,box:[.1,.1,.5,.7]}], relative_depth_png: png.toString('base64'),
  }}))
  await page.getByText('Analyser en local').click()
  await page.getByRole('button', {name: /Chaise \(score/}).click()
  await expect(page.getByLabel('Déjà en ma possession')).toBeChecked()
  await page.getByText('Voir la profondeur').click()
  await expect(page.getByAltText('Profondeur relative')).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByText('← Mes projets').click()
  await open.click()
  await expect(page.getByAltText(/Vue 1/)).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Supprimer' }).click()
  await expect(page.getByText('Aucune photo dans ce projet.')).toBeVisible()
  expect(name).toBe('')
})

test('studio : retrait ciblé et PNG de la vue sans sélection', async ({ page }) => {
  await login(page)
  await page.route('https://spatia.test/rest/v1/scene_versions**', route => route.fulfill({ json: [] }))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Studio 3D').click()
  await button('+ Chaise').click()
  await button('+ Lit').click()
  await button('Retirer : Lit').click()
  const select = page.getByLabel('Objet sélectionné')
  await expect(select.locator('option')).toHaveText(['Sélectionner', '1 · Chaise'])
  await expect(page.getByText(/Mobilier à acheter : 65 €/)).toBeVisible()
  async function png() {
    const pending = page.waitForEvent('download')
    await button('Exporter PNG').click()
    const file = await pending
    expect(file.suggestedFilename()).toBe('spatia.png')
    return readFile(await file.path())
  }
  const image = await png()
  expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  await select.selectOption({ index: 1 })
  expect((await png()).equals(image)).toBe(true)
  await button('Retirer : Chaise').click()
  await expect(select).toHaveCount(0)
  expect((await png()).equals(image)).toBe(false)
})

test('studio : contraintes, variantes, persistance et export', async ({ page }) => {
  await login(page)
  let snapshot: unknown
  await page.route('https://spatia.test/rest/v1/scene_versions**', async route => {
    if (route.request().method() === 'POST') {
      snapshot = route.request().postDataJSON()
      return route.fulfill({ status: 201, body: '' })
    }
    return route.fulfill({ json: snapshot ? [snapshot] : [] })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Studio 3D').click()
  await expect(page.locator('canvas')).toBeVisible()
  await expect(button('Appliquer en 3D')).toHaveCount(0)
  await page.getByLabel('J’ai vérifié les dimensions').check()
  await expect(page.getByText('Trois pistes d’aménagement')).toHaveCount(0)
  await expect(button('Ouvrir en 3D')).toHaveCount(0)
  await page.getByLabel('Budget mobilier').fill('50')
  await button('+ Canapé').click()
  await page.getByLabel('Centre X').fill('0')
  await expect(page.getByRole('alert')).toContainText('hors de la pièce')
  await expect(button('Enregistrer la scène')).toBeDisabled()
  await page.getByLabel('Centre X').fill('2')
  await page.getByLabel('Centre Z').fill('2')
  await button('Pivoter de 90°').click()
  await button('Enregistrer la scène').click()
  await expect(page.getByText('Version 1 enregistrée.')).toBeVisible()
  await button('← Mes projets').click()
  await button('Studio 3D').click()
  await expect(page.getByLabel('Budget mobilier')).toHaveValue('50')
  const download = page.waitForEvent('download')
  await button('Exporter GLB').click()
  expect((await download).suggestedFilename()).toBe('spatia.glb')
})

test('studio : piste Qwen, consentement FLUX, comparaison et reprise après quota', async ({ page }) => {
  await login(page)
  const png = await page.locator('.hero').screenshot()
  const jobs: { id:string, style:string, state:string, failure?:string }[] = []
  await page.route('https://spatia.test/rest/v1/scene_versions**', route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({ revision: 4, scene: { confirmed: true,
        direction:{name:'Bronze',prompt:'Un bureau élégant',description:'Chêne et bronze',photo:'test.webp'},
        items:[{kind:'desk',color:'#552211'}] } })
      return route.fulfill({status:201,body:''})
    }
    return route.fulfill({json:[{
    revision: 3, scene: { schema:1, confirmed:false, width:5, depth:4, height:2.5,
      budget:500, wall:'#ccccee', floor:'#eeeedd', items:[] },
    }]})
  })
  await page.route('https://spatia.test/storage/v1/**', route =>
    route.request().url().includes('/list/') ? route.fulfill({json:[{name:'first.webp'},{name:'test.webp'}]})
      : route.fulfill({body:png, contentType:'image/png'}))
  await page.route('https://spatia.test/rest/v1/ai_renders**', route => route.fulfill({json:jobs}))
  await page.route('https://spatia.test/rest/v1/design_plans**', route => route.fulfill({json:[]}))
  await page.route('https://spatia.test/functions/v1/room-plan', route => route.fulfill({json:{
    result:{budget:null,plans:[{name:'Bronze',description:'Chêne et bronze',floor:'#ccaabb',wall:'#fffddd',items:[['desk',.3,.4,0,'#552211']]}]},
  }}))
  await page.route('https://spatia.test/functions/v1/room-render', async route => {
    const body = route.request().postDataBuffer()!
    expect(body.includes('room.png')).toBeTruthy()
    const style = body.toString('latin1').match(/name="style"\r\n\r\n(\w+)/)?.[1]
    expect(style).toBe('scene')
    expect(body.toString('latin1')).toContain('name="photo"\r\n\r\ntest')
    const fail = jobs.length === 1
    jobs.unshift({ id:String(jobs.length),style:style!,state:fail ? 'failed' : 'ready',failure:fail ? 'quota' : undefined })
    await route.fulfill({ status:fail ? 429 : 200, json:{ code:fail ? 'quota' : 'ready' } })
  })
  await page.getByRole('button',{name:'Photos'}).click()
  await page.getByText('Imaginer cette pièce').nth(1).click()
  await page.getByLabel('Votre demande').fill('Un bureau élégant')
  await expect(page.getByLabel('Photo du projet')).toHaveValue('test.webp')
  await expect(page.getByAltText('Vue à envoyer à Qwen')).toBeVisible()
  await page.getByLabel(/J’accepte/).check()
  await page.getByText('Créer 1 plan avec Qwen').click()
  const preview = page.getByRole('region',{name:'Aperçu de Bronze'})
  await preview.scrollIntoViewIfNeeded()
  const canvas = preview.locator('canvas')
  await expect(canvas).toBeVisible()
  await preview.getByText('Explorer en 3D').click()
  const before = await canvas.screenshot()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x+box.width*.35,box.y+box.height*.4)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.4,{steps:5})
  await page.mouse.up()
  expect((await canvas.screenshot()).equals(before)).toBe(false)
  await preview.getByText('Plan 2D').click()
  await expect(preview.getByRole('img',{name:'Plan de Bronze'})).toBeVisible()
  await preview.getByRole('button',{name:'3D',exact:true}).click()
  await expect(canvas).toBeVisible()
  await page.getByText('Préparer le rendu photo').click()
  await expect(page.getByRole('heading',{name:'Bronze'})).toBeVisible()
  await expect(page.getByText(/Lin naturel|Jardin intérieur|Terre cuite/)).toHaveCount(0)
  const consent = page.getByLabel(/J’autorise/)
  const generate = page.getByRole('button',{name:'Générer le rendu photo'})
  await expect(generate).toBeVisible()
  await expect(generate).toBeDisabled()
  await expect(consent).toHaveCount(0)
  const photo = page.getByRole('combobox', {name:'Photo de référence'})
  await expect(photo).toHaveValue('test')
  const save = page.getByRole('button',{name:'Enregistrer la scène pour générer'})
  await expect(save).toBeDisabled()
  await page.getByLabel(/Je confirme les dimensions/).check()
  await save.click()
  await expect(consent).toBeVisible()
  await expect(photo).toHaveValue('test')
  await expect(generate).toBeDisabled()
  expect(jobs).toHaveLength(0)
  await consent.check()
  await generate.click()
  await expect(page.getByAltText('Rendu FLUX')).toBeVisible()
  await page.getByLabel('Comparer avant et après').press('Home')
  await expect(page.getByLabel('Comparer avant et après')).toHaveValue('0')
  await expect(consent).not.toBeChecked()
  await consent.check()
  await page.getByText('Générer une autre image').click()
  await expect(page.getByRole('alert')).toContainText('Quota atteint')
  await expect(page.getByAltText('Rendu FLUX')).toBeVisible()
  await expect(consent).not.toBeChecked()
  await consent.check()
  await page.getByText('Réessayer le rendu').click()
  await page.getByRole('button',{name:'Rendu 1'}).click()
  await expect(page.getByRole('button',{name:'Rendu 1'})).toHaveAttribute('aria-pressed','true')
  expect(jobs.map(job => job.style)).toEqual(['scene','scene','scene'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

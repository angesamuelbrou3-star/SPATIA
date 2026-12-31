import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const user = { id: 'fixture', email: 'test@example.org', user_metadata: {}, app_metadata: {} }
const session = { user, access_token: 'fixture', refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer' }

async function server(page: Page, signedIn = true) {
  if (signedIn) await page.addInitScript(value => {
    localStorage.setItem('sb-spatia-auth-token', JSON.stringify({ ...value, expires_at: Date.now() / 1000 + 3600 }))
  }, session)
  let rows: Record<string, unknown>[] = []
  await page.route('https://spatia.test/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/auth/v1/token') return route.fulfill({ json: session })
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: user })
    if (url.pathname !== '/rest/v1/projects') return route.fulfill({ json: [] })
    if (request.method() === 'GET') return route.fulfill({ json: rows })
    const id = url.searchParams.get('id')?.slice(3)
    const previous = rows.find(row => row.id === id)
    const row = {
      id: `p${rows.length}`, archived: false, ...previous, ...request.postDataJSON(),
      revision: Number(previous?.revision ?? 0) + 1, updated_at: new Date().toISOString(),
    }
    rows = [row, ...rows.filter(item => item.id !== row.id)]
    return route.fulfill({ json: [row] })
  })
  return () => rows
}

test('création au clavier, modification, archivage et restauration', async ({ page }, info) => {
  await server(page)
  await page.goto('/')
  await expect(page.getByText('Aucun projet en cours')).toBeVisible()
  await page.getByRole('button', { name: /Nouveau projet/ }).focus()
  await page.keyboard.press('Enter')
  const title = page.getByLabel('Nom du projet')
  await expect(title).toBeFocused()
  await title.fill('   ')
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  await title.fill('Les Lilas')
  await page.getByLabel('Pièce').selectOption('Bureau')
  await page.getByLabel('Notes').fill('Garder la bibliothèque')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.reload()
  const card = page.getByRole('article')
  await expect(card).toContainText('Bureau')
  await card.getByText('Les Lilas').click()
  await expect(page.getByLabel('Notes')).toHaveValue('Garder la bibliothèque')
  await title.fill('A'.repeat(80))
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(card).toContainText('A'.repeat(80))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('gallery.png'), fullPage: true })
  await page.getByText('Archiver', { exact: true }).click()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: /Archives/ }).click()
  await page.getByText('Restaurer').click()
  await expect(card).toHaveCount(0)
  await page.reload()
  await expect(card).toHaveCount(1)
})

test('illustration, accessibilité et fermeture du formulaire', async ({ page }, info) => {
  await server(page)
  await page.goto('/')
  await expect(page.locator('.hero img')).toHaveJSProperty('naturalWidth', 720)
  await page.screenshot({ path: info.outputPath('home.png'), fullPage: true })
  for (const state of ['home', 'dialog']) {
    if (state === 'dialog') await page.getByText('Nouveau projet', { exact: false }).first().click()
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.map(v => v.id)).toEqual([])
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
})

test('la connexion est requise puis ouvre le nouveau projet', async ({ page }, info) => {
  await server(page, false)
  await page.goto('/')
  const start = page.getByRole('button', { name: 'Commencer un projet' })
  await expect(start).toBeVisible()
  await expect(page.getByText('Nouveau projet')).toHaveCount(0)
  expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('welcome.png'), fullPage: true })
  await start.click()
  await expect(page.getByRole('heading', { name: 'Créer un compte' })).toBeVisible()
  await page.getByRole('button', { name: /Déjà inscrit/ }).click()
  await page.getByLabel('Adresse e-mail').fill(user.email)
  await page.getByLabel('Mot de passe').fill('test uniquement')
  await page.getByRole('button', { name: 'Connexion' }).click()
  await expect(page.getByLabel('Nom du projet')).toBeVisible()
})

test('ajoute au compte les projets créés sans connexion', async ({ page }) => {
  const rows = await server(page)
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('spatia.projects.v1', JSON.stringify([
    { id: 'a', title: 'Récent', room: 'Salon', notes: '', updated: 2, archived: false },
    { id: 'b', title: 'Ancien', room: 'Bureau', notes: 'Chêne', updated: 1, archived: true },
  ])))
  await page.reload()
  await page.getByRole('button', { name: 'Ajouter à mon compte' }).click()
  await expect(page.getByText('Vos projets sont maintenant dans votre compte.')).toBeVisible()
  await expect(page.getByRole('article')).toContainText('Récent')
  expect(rows().map(row => [row.title, row.archived])).toEqual([['Récent', false], ['Ancien', true]])
  expect(await page.evaluate(() => localStorage.getItem('spatia.projects.v1'))).toBe('[]')
  await page.reload()
  await expect(page.getByRole('article')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter à mon compte' })).toHaveCount(0)
})

test('ne pas écraser des données locales illisibles', async ({ page }) => {
  await server(page)
  await page.addInitScript(() => localStorage.setItem('spatia.projects.v1', 'invalid'))
  await page.goto('/')
  await expect(page.getByText('Aucun projet en cours')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('spatia.projects.v1'))).toBe('invalid')
})

test('mot de passe oublié : demande un lien puis choisit un nouveau mot de passe', async ({ page }, info) => {
  await server(page, false)
  let recover = 0
  const updates: unknown[] = []
  await page.route('https://spatia.test/auth/v1/recover**', route => {
    recover++
    expect(route.request().postDataJSON().email).toBe(user.email)
    expect(new URL(route.request().url()).searchParams.get('redirect_to')).toBe('http://127.0.0.1:5187')
    return route.fulfill({ json: {} })
  })
  await page.route('https://spatia.test/auth/v1/user', route => {
    if (route.request().method() === 'PUT') updates.push(route.request().postDataJSON().password)
    return route.fulfill({ json: user })
  })
  await page.route('https://spatia.test/auth/v1/logout**', route => route.fulfill({ status: 204 }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click()
  await page.getByLabel('Adresse e-mail').fill(user.email)
  await page.getByRole('button', { name: 'Recevoir un lien' }).click()
  await expect(page.getByText(/un lien vient d’être envoyé/)).toBeVisible()
  expect(recover).toBe(1)

  const jwt = ['{"alg":"HS256","typ":"JWT"}', '{"sub":"fixture","exp":4102444800}', 'x']
    .map(part => Buffer.from(part).toString('base64url')).join('.')
  await page.goto('about:blank')
  await page.goto(`/#access_token=${jwt}&refresh_token=fixture&expires_in=3600&token_type=bearer&type=recovery`)
  await expect(page.getByRole('heading', { name: 'Nouveau mot de passe' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Nouveau mot de passe' }).fill('nouveau-secret')
  await page.getByLabel('Confirmer le mot de passe').fill('autre-secret')
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
  await expect(page.getByText('Les deux mots de passe sont différents.')).toBeVisible()
  expect(updates).toEqual([])
  await page.getByLabel('Confirmer le mot de passe').fill('nouveau-secret')
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
  await expect(page.getByText(/Mot de passe modifié/)).toBeVisible()
  expect(updates).toEqual(['nouveau-secret'])
})

test('changer le mot de passe exige le mot de passe actuel', async ({ page }) => {
  await server(page)
  const updates: unknown[] = []
  const scopes: unknown[] = []
  await page.route('https://spatia.test/auth/v1/token**', route =>
    route.request().postDataJSON().password === 'ancien-secret'
      ? route.fulfill({ json: session })
      : route.fulfill({ status: 400, json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }))
  await page.route('https://spatia.test/auth/v1/user', route => {
    if (route.request().method() === 'PUT') updates.push(route.request().postDataJSON().password)
    return route.fulfill({ json: user })
  })
  await page.route('https://spatia.test/auth/v1/logout**', route => {
    scopes.push(new URL(route.request().url()).searchParams.get('scope'))
    return route.fulfill({ status: 204 })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Mon profil' }).click()
  await page.getByRole('button', { name: 'Changer mon mot de passe' }).click()
  for (const current of ['mauvais', 'ancien-secret']) {
    await page.getByLabel('Mot de passe actuel').fill(current)
    await page.getByRole('textbox', { name: 'Nouveau mot de passe' }).fill('nouveau-secret')
    await page.getByLabel('Confirmer le mot de passe').fill('nouveau-secret')
    await page.getByRole('button', { name: 'Changer le mot de passe' }).click()
    if (current === 'mauvais') {
      await expect(page.getByText('Mot de passe actuel incorrect.')).toBeVisible()
      expect(updates).toEqual([])
    }
  }
  await expect(page.getByText(/Mot de passe modifié/)).toBeVisible()
  expect(updates).toEqual(['nouveau-secret'])
  expect(scopes).toEqual(['others'])
  await expect(page.getByText('Espace privé', { exact: true })).toBeVisible()
})

test('un lien expiré explique comment en obtenir un nouveau', async ({ page }) => {
  await server(page, false)
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=expired')
  await expect(page.getByText(/Ce lien a expiré/)).toBeVisible()
  await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click()
  await expect(page.getByRole('button', { name: 'Recevoir un lien' })).toBeVisible()
})

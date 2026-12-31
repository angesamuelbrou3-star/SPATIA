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

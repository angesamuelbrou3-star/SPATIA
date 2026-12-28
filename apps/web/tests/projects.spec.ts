import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('création au clavier, modification, archivage et restauration', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.getByText('Aucun projet en cours')).toBeVisible()
  await page.getByRole('button', { name: /Nouveau projet/ }).focus()
  await page.keyboard.press('Enter')
  const title = page.getByLabel('Nom du projet')
  await expect(title).toBeFocused()
  await title.fill('   ')
  await expect(page.getByText('Enregistrer')).toBeDisabled()
  await title.fill('Les Lilas')
  await page.getByLabel('Pièce').selectOption('Bureau')
  await page.getByLabel('Notes').fill('Garder la bibliothèque')
  await page.getByText('Enregistrer').click()
  await page.reload()
  const card = page.getByRole('article')
  await expect(card).toContainText('Bureau')
  await card.getByText('Les Lilas').click()
  await expect(page.getByLabel('Notes')).toHaveValue('Garder la bibliothèque')
  await title.fill('A'.repeat(80))
  await page.getByText('Enregistrer').click()
  await expect(card).toContainText('A'.repeat(80))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('gallery.png'), fullPage: true })
  await page.getByText('Archiver', { exact: true }).click()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: /Archives/ }).click()
  await page.getByText('Restaurer').click()
  await page.reload()
  await expect(card).toHaveCount(1)
})

test('illustration, accessibilité et fermeture du formulaire', async ({ page }, info) => {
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

test('ne pas écraser des données locales illisibles', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('spatia.projects.v1', 'invalid'))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Lecture impossible')
  await expect(page.getByRole('button', { name: /Nouveau projet/ })).toBeDisabled()
  expect(await page.evaluate(() => localStorage.getItem('spatia.projects.v1'))).toBe('invalid')
})

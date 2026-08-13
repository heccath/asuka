// Smoke test UI du back-office web (projet web-shell — Chromium).
// Les écrans affichent actuellement des données de démonstration (socle
// SP2-T3) : on vérifie que le shell se rend correctement (routes, en-têtes,
// tableaux, blocs clés des parcours KYC / crédit / caisse / clôture).
//
// Actif uniquement avec E2E_WEB=1 (le serveur web 3004 démarre alors via
// webServer dans playwright.config.ts) — prévu pour la CI nightly.
import { expect, test } from '@playwright/test';

const RUN_WEB = process.env.E2E_WEB === '1';

test.skip(!RUN_WEB, 'Smoke UI : lancer avec E2E_WEB=1 (nécessite chromium + serveur web 3004)');

test.describe('Back-office (données de démo)', () => {
  test('tableau de bord : indicateurs + navigation', async ({ page }) => {
    await page.goto('/bo');
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await expect(page.getByText('Portefeuille en cours')).toBeVisible();
    // Navigation par le menu latéral.
    await page.getByRole('link', { name: 'Caisse', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Caisse', exact: true })).toBeVisible();
  });

  test('pastille d’état : API connectée (4004 répond)', async ({ page }) => {
    await page.goto('/bo');
    await expect(page.getByText('API connectée')).toBeVisible({ timeout: 10_000 });
  });

  test('file KYC : prospects à valider (US-C-05 → 07)', async ({ page }) => {
    await page.goto('/bo/prospects');
    await expect(page.getByRole('heading', { name: 'File KYC' })).toBeVisible();
    await expect(page.getByText('Prospects en attente')).toBeVisible();
    await expect(page.getByText('Awa Diallo')).toBeVisible();
    await expect(page.getByText('À valider').first()).toBeVisible();
  });

  test('crédits : contrats actifs et encours (US-C-23 → 28)', async ({ page }) => {
    await page.goto('/bo/credits');
    await expect(page.getByRole('heading', { name: 'Crédits', exact: true })).toBeVisible();
    await expect(page.getByText('Contrats actifs', { exact: true })).toBeVisible();
    await expect(page.getByText('CT-2026-001')).toBeVisible();
  });

  test('caisse : journal + comptage + clôture de journée (US-O-01 → 11)', async ({ page }) => {
    await page.goto('/bo/caisse');
    await expect(page.getByRole('heading', { name: 'Caisse', exact: true })).toBeVisible();
    await expect(page.getByText('Clôture de journée (US-O-08)')).toBeVisible();
    await expect(page.getByText('Solde théorique').first()).toBeVisible();
    await expect(page.getByText('Écart').first()).toBeVisible();
  });

  test('comptabilité : balance équilibrée + clôtures (US-O-14 → 23)', async ({ page }) => {
    await page.goto('/bo/comptabilite');
    await expect(page.getByRole('heading', { name: 'Comptabilité', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Balance' }).click();
    await expect(page.getByText('Balance équilibrée')).toBeVisible();
    await page.getByRole('tab', { name: 'Clôtures' }).click();
    await expect(page.getByText("Clôture du mois d'août 2026")).toBeVisible();
  });
});

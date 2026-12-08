// Smoke test UI du back-office web (projet web-shell — Chromium) + page de
// connexion (refonte). Depuis la refonte, /bo et /pf sont protégés : le test
// crée le fixture E2E, se connecte via l'API réelle (loginHttp) et injecte le
// jeton dans localStorage avant chaque navigation (AuthGate → /api/v1/me).
//
// Actif uniquement avec E2E_WEB=1 (le serveur web 3004 démarre alors via
// webServer dans playwright.config.ts) — prévu pour la CI nightly.
import { expect, test } from '@playwright/test';
import bcrypt from 'bcryptjs';

import {
  cleanupOperator,
  E2E_PASSWORD,
  loginHttp,
  setupOperator,
  type OperatorFixture,
} from './support';

const RUN_WEB = process.env.E2E_WEB === '1';
const API_URL = process.env.API_URL ?? 'http://localhost:4004';

test.skip(!RUN_WEB, 'Smoke UI : lancer avec E2E_WEB=1 (nécessite chromium + serveur web 3004)');

test.describe('Refonte web — connexion + back-office', () => {
  let fixture: OperatorFixture;
  let token: string;

  test.beforeAll(async () => {
    fixture = await setupOperator();
    token = await loginHttp(API_URL, fixture.emails.dg);
  });

  test.afterAll(async () => {
    if (fixture) {
      await cleanupOperator(fixture.admin);
      await fixture.admin.end();
    }
  });

  test.describe('Page de connexion', () => {
    test('login réel (API 4004) → redirection vers le back-office', async ({ page }) => {
      // Pas de jeton pré-injecté pour ce test (on teste le formulaire).
      await page.addInitScript(() => window.localStorage.clear());
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible();
      await page.getByLabel('Identifiant').fill(fixture.emails.dg);
      await page
        .getByLabel('Mot de passe', { exact: true })
        .fill(process.env.E2E_PASSWORD ?? 'E2ePass2026!');
      await page.getByRole('button', { name: 'Se connecter' }).click();
      await expect(page).toHaveURL(/\/bo$/);
      // Phase 9 (fin-F1) : le <h1> de /bo est un vœu dépendant de l'heure
      // (« Bonjour, Prénom » / « Bonsoir, Prénom », apps/web/src/app/bo/page.tsx)
      // depuis une phase antérieure — jamais remarqué car cette suite n'avait
      // jamais tourné jusqu'ici. Le fil d'Ariane, stable, confirme la page.
      await expect(page.getByRole('navigation', { name: "Fil d'Ariane" })).toContainText(
        'Tableau de bord'
      );
    });

    test('bouton « Explorer la démo » → mode démo (sans backend)', async ({ page }) => {
      await page.addInitScript(() => window.localStorage.clear());
      await page.goto('/login');
      await page.getByRole('button', { name: 'Explorer la démo' }).click();
      await expect(page).toHaveURL(/\/bo$/);
      await expect(page.getByRole('navigation', { name: "Fil d'Ariane" })).toContainText(
        'Tableau de bord'
      );
      await expect(page.getByText('Mamadou Ndiaye')).toBeVisible();
      // Déconnexion depuis le mode démo → retour à la page de connexion.
      await page.getByRole('button', { name: /Mamadou Ndiaye/ }).click();
      await page.getByRole('menuitem', { name: 'Se déconnecter' }).click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible();
    });

    test('connexion rapide (dev) : bouton « Administrateur » → back-office /bo', async ({
      page,
    }) => {
      // Opérateur unique (ADR-007) : plus de console /pf, l'unique tableau de
      // bord est /bo. Le compte est celui du seed 0007_rbac_operateur.sql
      // (proposé par la page /login en développement uniquement).
      await page.addInitScript(() => window.localStorage.clear());
      await page.goto('/login');
      // Le limiteur d'auth est à 10/min par IP : en cas de 429 (runs rapprochés),
      // on attend la fin de la fenêtre et on retente.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await page.getByRole('button', { name: /Administrateur/ }).click();
        try {
          await expect(page).toHaveURL(/\/bo/, { timeout: 8000 });
          return;
        } catch {
          await page.waitForTimeout(7000);
        }
      }
      throw new Error('Connexion rapide : rate limit persistante (429).');
    });
  });

  test.describe('Back-office (authentifié)', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(t => window.localStorage.setItem('asuka.auth.token', t), token);
    });

    test('tableau de bord : indicateurs + navigation', async ({ page }) => {
      await page.goto('/bo');
      await expect(page.getByRole('navigation', { name: "Fil d'Ariane" })).toContainText(
        'Tableau de bord'
      );
      await expect(page.getByText('Portefeuille en cours')).toBeVisible();
      // Navigation par le menu latéral.
      await page.getByRole('link', { name: 'Caisse', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Caisse', exact: true })).toBeVisible();
    });

    test('aucun lien du menu latéral ne renvoie une 404 (mode démo)', async ({ page }) => {
      test.setTimeout(300_000);
      await page.addInitScript(() => {
        window.localStorage.clear();
        window.localStorage.setItem('asuka.auth.demo', '1');
      });
      await page.goto('/bo');
      const links = page
        .getByRole('navigation', { name: 'Navigation principale' })
        .getByRole('link');
      const count = await links.count();
      expect(count).toBeGreaterThan(10);
      for (let i = 0; i < count; i += 1) {
        const href = await links.nth(i).getAttribute('href');
        expect(href, `lien ${i} sans href`).toBeTruthy();
        const response = await page.goto(href!, { waitUntil: 'domcontentloaded' });
        expect(response?.status(), `route ${href} → 404`).toBeLessThan(400);
      }
    });

    // NOTE : la console plateforme `/pf` et son test de non-régression ont été
    // supprimés avec elle (migration 0052, ADR-007). Le back-office `/bo` est
    // le seul tableau de bord — le test ci-dessus couvre déjà ses liens.

    test('pastille d’état : API connectée (4004 répond)', async ({ page }) => {
      await page.goto('/bo');
      await expect(page.getByText('API connectée')).toBeVisible({ timeout: 10_000 });
    });

    test('file KYC : prospect créé via l’API → visible à valider (US-C-05 → 07)', async ({
      page,
      request,
    }) => {
      const phone = `+22176${String(Date.now()).slice(-8)}`;
      const reg = await request.post(`${API_URL}/api/v1/prospects`, {
        data: { firstName: 'KycE2E', lastName: 'Prospect', phone, zone: 'Dakar' },
      });
      expect(reg.status()).toBe(201);

      await page.goto('/bo/prospects');
      await expect(page.getByRole('heading', { name: 'Prospects', exact: true })).toBeVisible();
      await expect(page.getByText('KycE2E Prospect')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText('À valider').first()).toBeVisible();
    });

    test('détail en modale depuis la liste clients (dossier KYC validé)', async ({
      page,
      request,
    }) => {
      // Crée + valide un dossier KYC complet via l'API (pièce + décision agent).
      const phone = `+22176${String(Date.now()).slice(-8)}`;
      const reg = await request.post(`${API_URL}/api/v1/prospects`, {
        data: { firstName: 'DetailE2E', lastName: 'Client', phone, zone: 'Dakar' },
      });
      expect(reg.status()).toBe(201);
      const { prospect } = (await reg.json()) as { prospect: { id: string } };

      const agentToken = await loginHttp(API_URL, fixture.emails.agent);
      const doc = await request.post(`${API_URL}/api/v1/clients/${prospect.id}/docs`, {
        headers: { Authorization: `Bearer ${agentToken}` },
        data: {
          documentType: 'cni',
          storageRef: 's3://e2e/cni-detail.png',
          validUntil: '2030-12-31',
        },
      });
      expect(doc.status()).toBe(201);
      await fixture.admin.query(
        `UPDATE client_documents SET status = 'valide' WHERE client_id = $1::uuid`,
        [prospect.id]
      );
      const kyc = await request.post(`${API_URL}/api/v1/clients/${prospect.id}/kyc`, {
        headers: { Authorization: `Bearer ${agentToken}` },
        data: { decision: 'valide' },
      });
      expect(kyc.status()).toBe(200);

      await page.goto('/bo/clients');
      await expect(
        page.getByRole('heading', { name: 'Clients', exact: true }).first()
      ).toBeVisible();
      await expect(page.getByText('DetailE2E Client')).toBeVisible({ timeout: 10_000 });
      // Un simple clic sur la ligne ouvre le détail en modale.
      await page.getByRole('row', { name: /DetailE2E Client/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(phone)).toBeVisible();
      await expect(dialog.getByText('KYC validé')).toBeVisible();
    });

    test('paramétrage : produits chargés depuis l’API + création réelle (Phase E)', async ({
      page,
    }) => {
      await page.goto('/bo/parametrage');
      await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
      // Produit E2E (support.ts) listé depuis /api/v1/products.
      await expect(page.getByText('E2E-CREDIT')).toBeVisible({ timeout: 10_000 });
      // Création via l'API (POST /api/v1/products).
      await page.getByRole('button', { name: 'Nouveau produit' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Code').fill('E2E-NEW');
      await dialog.getByLabel('Nom du produit').fill('Crédit test E2E');
      await dialog.getByRole('button', { name: 'Enregistrer' }).click();
      await expect(page.getByText('E2E-NEW')).toBeVisible({ timeout: 10_000 });
      // Préférences : chargées depuis /api/v1/tenant/settings + mise à jour API.
      await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
      const prefDialog = page.getByRole('dialog');
      await prefDialog.getByLabel('Seuil de double validation').fill('300 000');
      await prefDialog.getByRole('button', { name: 'Enregistrer' }).click();
      await expect(page.getByText('Préférences enregistrées')).toBeVisible();
      await expect(page.getByText('300 000 FCFA')).toBeVisible();
    });

    test('périmètre de consultation : sélecteur d’agence + switch (Phase S3)', async ({
      page,
      request,
    }) => {
      // Création d'une 2ᵉ agence via l'API (le sélecteur apparaît à partir de 2).
      const created = await request.post('http://localhost:4004/api/v1/structures', {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: 'Agence E2E Sud', type: 'agence', zone: 'Dakar Sud' },
      });
      expect(created.status()).toBe(201);

      await page.goto('/bo/clients');
      const selector = page.getByLabel('Périmètre de consultation');
      await expect(selector).toBeVisible({ timeout: 10_000 });
      await selector.selectOption({ label: 'Agence E2E Sud · Agence' });
      // Le switch recharge la page avec l'en-tête X-Structure validé par l'API.
      await expect(
        page.getByRole('heading', { name: 'Clients', exact: true }).first()
      ).toBeVisible();
      await expect(page.getByText('API connectée')).toBeVisible();
      const value = await selector.inputValue();
      expect(value).toBeTruthy();
      // Retour « Toutes les agences ».
      await selector.selectOption({ label: 'Toutes les agences' });
      await expect(
        page.getByRole('heading', { name: 'Clients', exact: true }).first()
      ).toBeVisible();
    });

    test('crédits : contrats actifs et encours (US-C-23 → 28)', async ({ page }) => {
      // Contrat + échéancier réels (produit E2E-CREDIT du fixture, SQL direct
      // comme pour les groupes). Opérateur unique : plus de tenant_id.
      const client = await fixture.admin.query<{ id: string }>(
        `INSERT INTO clients (structure_id, last_name, first_name, phone, status)
         VALUES ($1, 'Contrat', 'E2E', '77 888 00 00', 'client') RETURNING id`,
        [fixture.structureId]
      );
      const contract = await fixture.admin.query<{ id: string }>(
        `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, amount, interest_rate, status)
         VALUES ($1, $2, $3, 'CT-2026-001', 'credit', 500000, 0.18, 'actif') RETURNING id`,
        [client.rows[0].id, fixture.productId, fixture.structureId]
      );
      const schedule = await fixture.admin.query<{ id: string }>(
        `INSERT INTO loan_schedules (contract_id) VALUES ($1) RETURNING id`,
        [contract.rows[0].id]
      );
      for (let n = 1; n <= 6; n += 1) {
        await fixture.admin.query(
          `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total)
           VALUES ($1, CURRENT_DATE + ($2 * INTERVAL '1 month'), 83334, 7500, 0, 90834)`,
          [schedule.rows[0].id, String(n)]
        );
      }

      await page.goto('/bo/credits');
      await expect(page.getByRole('heading', { name: 'Crédits', exact: true })).toBeVisible();
      await expect(page.getByText('Contrats actifs', { exact: true })).toBeVisible();
      await expect(page.getByText('CT-2026-001')).toBeVisible({ timeout: 10_000 });
    });

    test('caisse : journal + comptage + clôture de journée (US-O-01 → 11)', async ({ page }) => {
      await page.goto('/bo/caisse');
      await expect(page.getByRole('heading', { name: 'Caisse', exact: true })).toBeVisible();
      await expect(page.getByText('Clôture de journée (US-O-08)')).toBeVisible();
      await expect(page.getByText('Solde théorique').first()).toBeVisible();
      await expect(page.getByText('Écart').first()).toBeVisible();
    });

    test('comptabilité : balance équilibrée + clôtures non exposées (US-O-14 → 23)', async ({
      page,
    }) => {
      await page.goto('/bo/comptabilite');
      await expect(page.getByRole('heading', { name: 'Comptabilité', exact: true })).toBeVisible();
      await page.getByRole('tab', { name: 'Balance' }).click();
      await expect(page.getByText('Balance équilibrée')).toBeVisible();
      await page.getByRole('tab', { name: 'Clôtures' }).click();
      await expect(page.getByText("ne sont pas exposées par l'API")).toBeVisible();
    });

    test('groupes solidaires : constitution via API (agent) + liste et détail', async ({
      page,
      request,
    }) => {
      // Produit credit_groupe + 3 clients (SQL direct).
      const p = await fixture.admin.query<{ id: string }>(
        `INSERT INTO products (code, name, type, status)
         VALUES ('E2E-GROUPE', 'Credit groupe E2E', 'credit_groupe', 'actif') RETURNING id`
      );
      const clientIds: string[] = [];
      for (let i = 1; i <= 3; i += 1) {
        const c = await fixture.admin.query<{ id: string }>(
          `INSERT INTO clients (structure_id, last_name, first_name, phone, status)
           VALUES ($1, 'Groupe', 'E2E ' || $2, '77 999 00 0' || $2, 'client') RETURNING id`,
          [fixture.structureId, String(i)]
        );
        clientIds.push(c.rows[0].id);
      }

      // L'agent a groupes.creer (copié du template DEMO) — constitution via API.
      const agentToken = await loginHttp(API_URL, fixture.emails.agent);
      const created = await request.post(`${API_URL}/api/v1/groups`, {
        headers: { Authorization: `Bearer ${agentToken}` },
        data: {
          name: 'Groupe solidaire E2E',
          productId: p.rows[0].id,
          members: clientIds.map(clientId => ({ clientId })),
        },
      });
      expect(created.status()).toBe(201);

      // Le DG (groupes.lire) voit le groupe dans la liste et son détail.
      await page.goto('/bo/groupes');
      await expect(page.getByRole('heading', { name: 'Groupes solidaires' })).toBeVisible();
      await expect(page.getByText('Groupe solidaire E2E')).toBeVisible({ timeout: 10_000 });
      await page.getByRole('row', { name: /Groupe solidaire E2E/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('3 membre(s) · caution solidaire')).toBeVisible();
      await expect(dialog.getByText(/Groupe E2E 1/).first()).toBeVisible();
    });

    test('agences : création via API + transfert de membre + fermeture avec motif (S5.2)', async ({
      page,
      request,
    }) => {
      const created = await request.post(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: 'Agence E2E Nord', type: 'agence', zone: 'Dakar Nord' },
      });
      expect(created.status()).toBe(201);

      // Identifiant de l'agent (à transférer) — gate utilisateurs.lire (DG).
      const usersRes = await request.get(`${API_URL}/api/v1/portal/users`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(usersRes.status()).toBe(200);
      const { users } = (await usersRes.json()) as {
        users: Array<{ id: string; email: string | null }>;
      };
      const agent = users.find(u => u.email === fixture.emails.agent);
      expect(agent).toBeTruthy();

      await page.goto('/bo/agences');
      await expect(page.getByRole('heading', { name: 'Agences', exact: true })).toBeVisible();
      await expect(page.getByText('Agence E2E Nord', { exact: true })).toBeVisible({
        timeout: 10_000,
      });

      // Transfert d'un membre depuis la modale.
      await page.getByRole('row', { name: /Agence E2E Nord/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Transférer un membre' }).click();
      const select = dialog.getByLabel('Utilisateur à rattacher');
      const option = select.locator('option', { hasText: fixture.emails.agent });
      await select.selectOption((await option.getAttribute('value')) ?? '');
      await dialog.getByRole('button', { name: 'Rattacher le membre' }).click();
      await expect(dialog.getByText(/Membre rattaché à Agence E2E Nord/)).toBeVisible();

      // Fermeture avec motif obligatoire.
      await dialog.getByRole('button', { name: 'Fermer l’agence' }).click();
      await dialog.getByRole('button', { name: 'Confirmer la fermeture' }).click();
      await expect(dialog.getByText('Le motif de fermeture est obligatoire.')).toBeVisible();
      await dialog.getByLabel('Motif de fermeture (obligatoire)').fill('Fusion avec le siège');
      await dialog.getByRole('button', { name: 'Confirmer la fermeture' }).click();
      await expect(dialog.getByText(/Agence E2E Nord fermée/)).toBeVisible();
      await dialog.getByText('Fermer', { exact: true }).click();
      // Fermeture = soft delete : l'agence disparaît de la liste (RG-S4).
      await expect(page.getByRole('row', { name: /Agence E2E Nord/ })).toHaveCount(0);
    });

    test('chef d’agence : périmètre limité à son agence (S5.3)', async ({ page, request }) => {
      // Agence dédiée + utilisateur chef_agence rattaché (SQL direct).
      const created = await request.post(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: 'Agence E2E Chef', type: 'agence', zone: 'Rufisque' },
      });
      expect(created.status()).toBe(201);
      const { structure } = (await created.json()) as { structure: { id: string } };
      const chefRes = await fixture.admin.query<{ id: string }>(
        `INSERT INTO users (structure_id, level, email, password_hash, status)
         VALUES ($1, 'operateur', 'chef@e2e.test', $2, 'actif') RETURNING id`,
        [structure.id, await bcrypt.hash(E2E_PASSWORD, 10)]
      );
      // Matrice RBAC globale (seed 0007) : roles.code est unique (migration 0056).
      await fixture.admin.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1::uuid, r.id FROM roles r WHERE r.code = 'chef_agence'`,
        [chefRes.rows[0].id]
      );

      // Le chef ne voit QUE son agence (app_visible_structures).
      const chefToken = await loginHttp(API_URL, 'chef@e2e.test');
      const structuresRes = await request.get(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${chefToken}` },
      });
      expect(structuresRes.status()).toBe(200);
      const { structures } = (await structuresRes.json()) as { structures: Array<{ id: string }> };
      expect(structures.map(s => s.id)).toEqual([structure.id]);

      // Consulter le siège (X-Structure hors périmètre) → 403.
      const forbidden = await request.get(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${chefToken}`, 'X-Structure': fixture.structureId },
      });
      expect(forbidden.status()).toBe(403);

      // Web : le sélecteur multi-agences n'apparaît pas pour le chef.
      await page.addInitScript(t => window.localStorage.setItem('asuka.auth.token', t), chefToken);
      await page.goto('/bo');
      await expect(page.getByRole('navigation', { name: "Fil d'Ariane" })).toContainText(
        'Tableau de bord'
      );
      await expect(page.getByLabel('Périmètre de consultation')).toHaveCount(0);
    });

    test('création déléguée : un porteur de utilisateurs.configurer sans roles.configurer ne peut pas s’attribuer un rôle qui le donne (non-élévation, phase 9 fin-F1)', async ({
      request,
    }) => {
      // Aucun des 8 rôles métier seedés (migration 0103) ne combine
      // `utilisateurs.configurer` sans `roles.configurer` (seuls dg/
      // super_admin créent des comptes, et les deux ont déjà roles.configurer)
      // — le garde-fou d'élévation (fin-C2, DEC-P4-elevation) n'est donc
      // exercé par AUCUN rôle seedé aujourd'hui. Rôle personnalisé créé en
      // SQL direct (même patron que les fiches chef_agence plus haut — seule
      // la vérification d'élévation elle-même doit passer par l'API, pas sa
      // préparation) : donne `utilisateurs.configurer` SANS `roles.configurer`,
      // exactement le scénario réel que le garde-fou doit couvrir (un rôle
      // personnalisé créé après coup par le DG via l'éditeur RBAC).
      const roleRes = await fixture.admin.query<{ id: string }>(
        `INSERT INTO roles (code, name) VALUES ($1, 'RH E2E (sans roles.configurer)') RETURNING id`,
        [`rh_e2e_${Date.now()}`]
      );
      const roleId = roleRes.rows[0].id;
      await fixture.admin.query(
        `INSERT INTO role_permissions (role_id, module, action) VALUES ($1, 'utilisateurs', 'configurer')`,
        [roleId]
      );

      const created = await request.post(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: 'Agence E2E NonElevation', type: 'agence', zone: 'Rufisque' },
      });
      expect(created.status()).toBe(201);
      const { structure } = (await created.json()) as { structure: { id: string } };
      const rhRes = await fixture.admin.query<{ id: string }>(
        `INSERT INTO users (structure_id, level, email, password_hash, status)
         VALUES ($1, 'operateur', 'rh-nonelev@e2e.test', $2, 'actif') RETURNING id`,
        [structure.id, await bcrypt.hash(E2E_PASSWORD, 10)]
      );
      await fixture.admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
        rhRes.rows[0].id,
        roleId,
      ]);
      const rhToken = await loginHttp(API_URL, 'rh-nonelev@e2e.test');

      // Ce rôle donne utilisateurs.configurer (atteint la route) mais PAS
      // roles.configurer — tenter de créer un compte avec le rôle `dg` (qui
      // donne roles.configurer) doit être refusé.
      const escalation = await request.post(`${API_URL}/api/v1/portal/users`, {
        headers: { Authorization: `Bearer ${rhToken}` },
        data: {
          email: 'escalade@e2e.test',
          password: E2E_PASSWORD,
          firstName: 'Escalade',
          lastName: 'Test',
          structureId: structure.id,
          roleCodes: ['dg'],
        },
      });
      expect(escalation.status()).toBe(403);
      const body = (await escalation.json()) as { message?: string };
      expect(body.message).toMatch(/Élévation de privilège refusée/);

      // Le même utilisateur PEUT créer un compte avec un rôle qu'il ne
      // détient pas lui-même, tant que ce rôle ne donne pas roles.configurer
      // (RG-Q5, rôles spécialisés non hiérarchiques — DEC-P4-elevation) :
      // non régressé par le garde-fou ci-dessus.
      const allowed = await request.post(`${API_URL}/api/v1/portal/users`, {
        headers: { Authorization: `Bearer ${rhToken}` },
        data: {
          email: 'delegue-ok@e2e.test',
          password: E2E_PASSWORD,
          firstName: 'Delegue',
          lastName: 'Ok',
          structureId: structure.id,
          roleCodes: ['caissier'],
        },
      });
      expect(allowed.status()).toBe(201);
    });

    test('utilisateurs : le DG crée un caissier rattaché à une agence + change ses rôles (test direction)', async ({
      page,
      request,
    }) => {
      // Agence dédiée pour le rattachement.
      const created = await request.post(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: 'Agence E2E RH', type: 'agence', zone: 'Dakar Ouest' },
      });
      expect(created.status()).toBe(201);

      await page.goto('/bo/utilisateurs');
      await expect(page.getByRole('heading', { name: 'Utilisateurs' })).toBeVisible();
      await expect(page.getByText(fixture.emails.agent)).toBeVisible({ timeout: 10_000 });

      // Création : caissier rattaché à l'agence.
      await page.getByRole('button', { name: 'Nouvel utilisateur' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Email').fill('caissier-rh@e2e.test');
      await dialog.getByLabel('Mot de passe provisoire').fill(E2E_PASSWORD);
      await dialog
        .getByLabel('Agence de rattachement')
        .selectOption({ label: 'Agence E2E RH · Agence' });
      await dialog.getByRole('checkbox', { name: /Caissier/ }).check();
      await dialog.getByRole('button', { name: 'Créer le compte' }).click();
      await expect(page.getByText('caissier-rh@e2e.test')).toBeVisible({ timeout: 10_000 });

      // Changement de rôles depuis le détail.
      await page.getByRole('row', { name: /caissier-rh@e2e.test/ }).click();
      const detail = page.getByRole('dialog');
      await detail.getByRole('checkbox', { name: /Agent de terrain/ }).check();
      await detail.getByRole('button', { name: 'Enregistrer les rôles' }).click();
      await expect(detail.getByText('Rôles enregistrés.')).toBeVisible();
      await detail.getByText('Fermer', { exact: true }).click();

      // Désactivation.
      await page.getByRole('row', { name: /caissier-rh@e2e.test/ }).click();
      const detail2 = page.getByRole('dialog');
      await detail2.getByRole('button', { name: 'Désactiver' }).click();
      await expect(detail2.getByText('Statut mis à jour.')).toBeVisible();
      await detail2.getByText('Fermer', { exact: true }).click();
      await expect(
        page.getByRole('row', { name: /caissier-rh@e2e.test/ }).getByText('Désactivé')
      ).toBeVisible();
    });

    test('caisses : le DG crée une caisse rattachée à une agence (test direction)', async ({
      page,
      request,
    }) => {
      const created = await request.post(`${API_URL}/api/v1/structures`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name: 'Agence E2E Cash', type: 'agence', zone: 'Mbao' },
      });
      expect(created.status()).toBe(201);
      const { structure } = (await created.json()) as { structure: { id: string } };

      await page.goto('/bo/agences');
      await expect(page.getByText('Agence E2E Cash', { exact: true })).toBeVisible({
        timeout: 10_000,
      });
      await page.getByRole('row', { name: /Agence E2E Cash/ }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Caisses de l’agence')).toBeVisible();
      await expect(dialog.getByText('Aucune caisse rattachée.')).toBeVisible();

      await dialog.getByRole('button', { name: 'Nouvelle caisse' }).click();
      await dialog.getByLabel('Nom de la caisse').fill('Caisse principale E2E');
      await dialog.getByLabel('Fond de caisse (FCFA)', { exact: true }).fill('25000');
      await dialog.getByLabel('Plafond de caisse (FCFA)', { exact: true }).fill('500000');
      await dialog.getByRole('button', { name: 'Créer la caisse' }).click();
      await expect(
        dialog.getByText('Caisse créée — ouverture au guichet (caisse.ouvrir).')
      ).toBeVisible();
      await expect(dialog.getByText('Caisse principale E2E')).toBeVisible();

      // Vérification API : la caisse est bien rattachée à l'agence, fermée.
      const registersRes = await request.get(`${API_URL}/api/v1/cash/registers`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(registersRes.status()).toBe(200);
      const { registers } = (await registersRes.json()) as {
        registers: Array<{ name: string; structureId: string; status: string }>;
      };
      const caisse = registers.find(r => r.name === 'Caisse principale E2E');
      expect(caisse).toBeTruthy();
      expect(caisse?.structureId).toBe(structure.id);
      expect(caisse?.status).toBe('fermee');
    });

    test('caisse : le caissier ouvre la journée et enregistre une opération (réel)', async ({
      page,
    }) => {
      const caissierToken = await loginHttp(API_URL, fixture.emails.caissier1);
      await page.addInitScript(
        t => window.localStorage.setItem('asuka.auth.token', t),
        caissierToken
      );
      await page.goto('/bo/caisse');
      await expect(page.getByRole('heading', { name: 'Caisse', exact: true })).toBeVisible();
      // La caisse seedée (fermée par le parcours clôture) est sélectionnée.
      const caisseSelect = page.getByLabel('Caisse');
      await expect(caisseSelect).toContainText('Caisse E2E');
      const option = caisseSelect.locator('option', { hasText: 'Caisse E2E' });
      await caisseSelect.selectOption((await option.getAttribute('value')) ?? '');
      // La caisse démarre fermée → le caissier ouvre la journée.
      await page.getByRole('button', { name: 'Ouvrir la journée' }).click();
      const openDialog = page.getByRole('dialog');
      await openDialog.getByLabel('Fonds de départ (FCFA)').fill('50000');
      await openDialog.getByRole('button', { name: 'Ouvrir', exact: true }).click();
      await expect(
        page.getByText('Journée ouverte — la caisse accepte les opérations.')
      ).toBeVisible();

      // Encaissement sous le plafond → validé immédiatement.
      await page.getByRole('button', { name: 'Nouvelle opération' }).click();
      const opDialog = page.getByRole('dialog');
      await opDialog.getByLabel('Catégorie').selectOption('echeance');
      await opDialog.getByLabel('Montant (FCFA)').fill('25000');
      await opDialog.getByRole('button', { name: "Enregistrer l'opération" }).click();
      await expect(page.getByText('Opération enregistrée — reçu numéroté généré.')).toBeVisible();
      await expect(page.getByText('25 000 FCFA', { exact: true })).toBeVisible({ timeout: 10_000 });
    });

    test('tableau de bord par agence : les KPIs suivent le sélecteur (S4.2, démo)', async ({
      page,
    }) => {
      // Attention : addInitScript s'exécute à CHAQUE navigation — ne pas
      // effacer localStorage (le périmètre choisi doit survivre au reload).
      await page.addInitScript(() => {
        window.localStorage.removeItem('asuka.auth.token');
        window.localStorage.setItem('asuka.auth.demo', '1');
      });
      await page.goto('/bo');
      await expect(page.getByText(/Vue : Toutes les agences/)).toBeVisible();
      const before = await page.getByLabel('Indicateurs clés').innerText();
      await page.getByLabel('Périmètre de consultation').selectOption('demo-pikine');
      await expect(page.getByText(/Vue : Agence Pikine/)).toBeVisible();
      const after = await page.getByLabel('Indicateurs clés').innerText();
      expect(after).not.toBe(before);
    });
  });

  test.describe('Espace client (E6)', () => {
    test('lien depuis la page de connexion → login téléphone + OTP', async ({ page }) => {
      await page.addInitScript(() => window.localStorage.clear());
      await page.goto('/login');
      await page.getByRole('link', { name: /Accéder à l.espace client/ }).click();
      await expect(page).toHaveURL(/\/client\/login$/);
      await expect(page.getByRole('heading', { name: 'Bienvenue' })).toBeVisible();
      await expect(page.getByLabel('Téléphone')).toBeVisible();
      await page.getByRole('button', { name: 'Recevoir un code' }).click();
      // Téléphone vide → message d'erreur de validation (pas d'appel API).
      // Re-clic si le serveur dev était en recompilation (le 1er clic se perd).
      await expect
        .poll(
          async () => {
            const visible = await page.getByText('Numéro de téléphone invalide.').isVisible();
            if (!visible) {
              await page
                .getByRole('button', { name: 'Recevoir un code' })
                .click()
                .catch(() => undefined);
            }
            return visible;
          },
          { timeout: 15_000 }
        )
        .toBe(true);
    });

    test('mode démo → portefeuille + simulateur', async ({ page }) => {
      await page.addInitScript(() => window.localStorage.clear());
      await page.goto('/client/login');
      await page.getByRole('button', { name: 'Explorer en démo' }).click();
      await expect(page).toHaveURL(/\/client\/portefeuille$/);
      await expect(page.getByRole('heading', { name: 'Bonjour Awa Diop' })).toBeVisible();
      await expect(page.getByText('CT-2025-0184')).toBeVisible();
      await expect(page.getByText('EP-000231')).toBeVisible();
      // Navigation vers le simulateur + calcul d'un échéancier.
      await page.getByRole('link', { name: 'Simulateur' }).click();
      await expect(page.getByRole('heading', { name: 'Simulateur de crédit' })).toBeVisible();
      await page.getByRole('button', { name: 'Calculer' }).click();
      await expect(page.getByText('Mensualité estimée')).toBeVisible();
      await expect(page.getByText('Solde restant')).toBeVisible();
    });
  });
});

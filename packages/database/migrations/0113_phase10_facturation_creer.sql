-- Phase 10 (D10d) : génération réelle des factures et enregistrement des
-- règlements. Le module `facturation` n'avait que la permission `lire`
-- (seed 0012) — le module était explicitement LECTURE SEULE. On ajoute
-- `facturation.creer`, qui gate désormais `generateMonthlyInvoice()` et
-- `recordInvoicePayment()`, aux deux rôles qui portent déjà `facturation.lire`
-- (`comptable`, `dg`) — même porteurs, capacité supplémentaire d'écriture.
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, v.module, v.action
  FROM roles r
 CROSS JOIN (VALUES
    ('comptable', 'facturation', 'creer'),
    ('dg',        'facturation', 'creer')
  ) AS v(role_code, module, action)
 WHERE r.code = v.role_code
ON CONFLICT (role_id, module, action) DO NOTHING;

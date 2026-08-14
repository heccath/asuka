import { Badge, Card, StatCard, Tabs } from '../../../components/ui';

// Facturation opérateur (US-P-19 → 21) — données de démo alignées sur les services API SP19.
const invoices = [
  ['2025-08', '250 000', '52 350', '302 350', 'payee'],
  ['2025-07', '250 000', '61 875', '311 875', 'payee'],
  ['2025-06', '250 000', '48 900', '298 900', 'payee'],
  ['2025-05', '250 000', '72 150', '322 150', 'partielle'],
] as const;

const consumption = [
  ['SMS', '2 094', '52 350'],
  ['Transactions', '3 490', '52 350'],
  ['Abonnement mensuel', '1', '250 000'],
  ['Total', '', '354 700'],
] as const;

const byStructure = [
  ['Siège — Dakar', '1 204', '18 060'],
  ['Agence Pikine', '846', '12 690'],
  ['Agence Rufisque', '720', '10 800'],
  ['Agence Thiès', '420', '6 300'],
  ['Boutique Kaolack', '300', '4 500'],
] as const;

export default function FacturationPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
        Back-office · IMF Dakar
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
        Facturation
      </h1>
        <p className="mt-1 text-sm text-slate-500">
          Abonnement, consommation SMS et transactions, règlements (US-P-19 → 21).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Facture du mois" value="354 700 F" delta={{ value: 'en attente', direction: 'up', positive: false }} />
        <StatCard label="Payé ce mois" value="0 F" delta={{ value: '—', direction: 'down', positive: false }} />
        <StatCard label="SMS envoyés" value="2 094" delta={{ value: '+12 % vs juil.', direction: 'up', positive: true }} />
        <StatCard label="Transactions" value="3 490" delta={{ value: '−4 % vs juil.', direction: 'down', positive: false }} />
      </div>

      <Tabs
        ariaLabel="Facturation opérateur"
        tabs={[
          {
            id: 'factures',
            label: 'Factures',
            content: (
              <Card
                title="Historique des factures"
                subtitle="Génération mensuelle idempotente (1 facture par période) — détail lignes + règlements"
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                        <th className="px-3 py-2 font-medium">Période</th>
                        <th className="px-3 py-2 font-medium">Abonnement</th>
                        <th className="px-3 py-2 font-medium">Consommation</th>
                        <th className="px-3 py-2 font-medium">Total</th>
                        <th className="px-3 py-2 font-medium">Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map(([period, sub, cons, total, status]) => (
                        <tr key={period} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-2.5 font-medium text-slate-800">{period}</td>
                          <td className="px-3 py-2.5 text-slate-500">{sub} F</td>
                          <td className="px-3 py-2.5 text-slate-500">{cons} F</td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">{total} F</td>
                          <td className="px-3 py-2.5">
                            <Badge tone={status === 'payee' ? 'brand' : 'warning'}>{status}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ),
          },
          {
            id: 'consommation',
            label: 'Consommation',
            content: (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Card title="Détail du mois courant" subtitle="Tarifs depuis tenants.config.billing (défauts socle : 250 000 F abonnement, 25 F SMS, 15 F transaction)">
                  <div className="space-y-2 text-sm">
                    {consumption.map(([label, qty, amount]) => (
                      <div
                        key={String(label)}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                          label === 'Total'
                            ? 'border-slate-200 bg-slate-800 font-semibold text-white'
                            : 'border-slate-100 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span>{String(label)}</span>
                        <span className="tabular-nums">
                          {qty ? `${String(qty)} · ` : ''}
                          {amount} F
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>

                <Card title="Transactions par structure" subtitle="Coût facturé par agence (US-P-20)">
                  <div className="space-y-2 text-sm">
                    {byStructure.map(([name, qty, amount]) => (
                      <div
                        key={String(name)}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                      >
                        <span className="text-slate-700">{String(name)}</span>
                        <span className="tabular-nums text-slate-500">
                          {String(qty)} op · {String(amount)} F
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            ),
          },
          {
            id: 'reglements',
            label: 'Règlements',
            content: (
              <Card
                title="Paiements enregistrés"
                subtitle="Partiel ou total — méthode mobile money / virement / espèces, référence de rapprochement (US-P-21)"
              >
                <div className="space-y-3 text-sm">
                  {[
                    ['2025-06-28', '322 150', 'virement', 'VIR-88231', 'payee'],
                    ['2025-05-15', '200 000', 'mobile_money', 'WAVE-55409', 'partielle'],
                  ].map(([date, amount, method, ref, status]) => (
                    <div
                      key={ref}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                    >
                      <div>
                        <p className="font-medium text-slate-800">{date} · {amount} F</p>
                        <p className="text-xs text-slate-500">{method} · {ref}</p>
                      </div>
                      <Badge tone={status === 'payee' ? 'brand' : 'warning'}>{status}</Badge>
                    </div>
                  ))}
                  <p className="text-xs text-slate-400">
                    Un sur-paiement est refusé (montant &gt; solde restant) — la facture passe à « partielle »
                    puis « payee » au solde complet.
                  </p>
                </div>
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}

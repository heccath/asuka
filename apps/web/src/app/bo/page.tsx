import { Card, StatCard } from '../../components/ui';

const fmt = (n: number): string =>
  new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'XOF',
    maximumFractionDigits: 0,
  }).format(n);

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Tableau de bord
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Vue consolidée du portefeuille — données de démonstration (socle SP2-T3).
        </p>
      </section>

      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Indicateurs clés"
      >
        <StatCard
          label="Portefeuille en cours"
          value={fmt(3_650_000)}
          delta={{ value: '4,2 %', direction: 'up', positive: true }}
          hint="vs mois dernier"
          tone="brand"
        />
        <StatCard
          label="Épargne collectée"
          value={fmt(2_180_000)}
          delta={{ value: '1,8 %', direction: 'up', positive: true }}
          hint="ce mois"
          tone="success"
        />
        <StatCard
          label="Impayés > 30 j"
          value={fmt(450_000)}
          delta={{ value: '2 dossiers', direction: 'up', positive: false }}
          hint="à relancer"
          tone="danger"
        />
        <StatCard
          label="Taux de remboursement"
          value="96,4 %"
          delta={{ value: '0,6 pt', direction: 'up', positive: true }}
          hint="objectif 95 %"
          tone="neutral"
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Actions rapides" subtitle="Les entrées les plus fréquentes">
          <ul className="space-y-2 text-sm">
            {[
              ['/bo/prospects', 'Nouveau prospect'],
              ['/bo/demandes', 'Demande de crédit'],
              ['/bo/caisse', 'Opération de caisse'],
              ['/bo/recouvrement', 'File des impayés'],
            ].map(([href, label]) => (
              <li key={href}>
                <a
                  href={href}
                  className="text-primary-700 hover:bg-primary-50 block rounded-md px-2 py-1.5"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="À traiter" subtitle="Files de travail" className="lg:col-span-2">
          <ul className="space-y-3 text-sm">
            {[
              ['Validations KYC en attente', 4, 'danger'],
              ['Demandes au comité', 2, 'warning'],
              ['Clôtures de caisse à valider', 1, 'info'],
              ['Relances J+1 programmées', 12, 'neutral'],
            ].map(([label, count, tone]) => (
              <li key={String(label)} className="flex items-center justify-between gap-3">
                <span className="text-slate-700">{String(label)}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    tone === 'danger'
                      ? 'bg-danger-bg text-danger'
                      : tone === 'warning'
                        ? 'bg-warning-bg text-warning'
                        : tone === 'info'
                          ? 'bg-info-bg text-info'
                          : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {String(count)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

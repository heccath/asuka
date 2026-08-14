import { Badge, Card, StatCard, Tabs } from '../../../components/ui';

// Vue opérateur (US-P-18) — données de démo alignées sur les services API SP18.
const kpis = [
  ['Utilisateurs', '12'],
  ['Structures', '5'],
  ['Contrats', '847'],
  ['Feature flags', '7/9'],
] as const;

const kpiDeltas: { value: string; direction: 'up' | 'down'; positive: boolean }[] = [
  { value: 'actifs · 3 invités', direction: 'up', positive: true },
  { value: '1 siège · 4 agences', direction: 'up', positive: true },
  { value: '+18 ce mois', direction: 'up', positive: true },
  { value: 'activés', direction: 'up', positive: true },
];

const features = [
  ['tontine', true],
  ['credit_groupe', true],
  ['epargne', false],
  ['micro_assurance', false],
  ['mobile_money', true],
  ['api_publique', false],
  ['e_signature', false],
  ['biometrie', false],
  ['multi_devises', true],
] as const;

const users = [
  ['Mamadou Ndiaye', 'm.ndiaye@imf-dakar.sn', 'Super admin', 'actif'],
  ['Aïssatou Fall', 'a.fall@imf-dakar.sn', 'Caissier — Siège', 'actif'],
  ['Ousmane Diop', 'o.diop@imf-dakar.sn', 'Comptable', 'actif'],
  ['Fatou Niang', 'f.niang@imf-dakar.sn', 'Agent recouvrement', 'inactif'],
  ['Sokhna Gueye', 's.gueye@imf-dakar.sn', 'DG', 'invite'],
] as const;

export default function PortailPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
        Back-office · IMF Dakar
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
        Portail self-service
      </h1>
        <p className="mt-1 text-sm text-slate-500">
          Identité de l&apos;opérateur, paramètres du tenant, feature flags et utilisateurs
          (US-P-12 → 14, 17, 18).
        </p>
      </section>

      {/* Vue opérateur (US-P-18) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map(([label, value], i) => (
          <StatCard key={label} label={label} value={value} delta={kpiDeltas[i]} />
        ))}
      </div>

      <Tabs
        ariaLabel="Portail self-service"
        tabs={[
          {
            id: 'branding',
            label: 'Branding',
            content: (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Card
                  title="Identité visuelle"
                  subtitle="Couleurs, logo et nom affichés dans vos espaces (US-P-13)"
                >
                  <div className="space-y-3 text-sm">
                    <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <div className="grid size-10 place-items-center rounded-xl bg-[#0e7490] font-bold text-white">
                        I
                      </div>
                      <div>
                        <p className="font-medium text-slate-800">IMF Dakar</p>
                        <p className="text-xs text-slate-500">code DEMO · Sénégal · XOF</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {['#0e7490', '#155e75', '#f59e0b', '#f8fafc'].map(c => (
                        <span
                          key={c}
                          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          <span className="size-3 rounded-full border border-slate-200" style={{ backgroundColor: c }} />
                          {c}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-slate-400">
                      Couleurs d&apos;accent injectées dans la page de connexion et les notifications.
                    </p>
                  </div>
                </Card>

                <Card title="Paramètres du tenant" subtitle="Devises et langues actives (US-P-14)">
                  <div className="space-y-3 text-sm">
                    {[
                      ['Devises', ['XOF', 'XAF']],
                      ['Langues', ['fr', 'wo', 'en']],
                      ['Fuseau', 'Africa/Dakar'],
                      ['Canal OTP', 'SMS · e-mail'],
                    ].map(([k, v]) => (
                      <div key={String(k)} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                        <span className="text-slate-500">{String(k)}</span>
                        <span className="font-medium text-slate-800">
                          {Array.isArray(v) ? v.join(', ') : String(v)}
                        </span>
                      </div>
                    ))}
                    <p className="text-xs text-slate-400">
                      Les changements sont tracés dans l&apos;audit (action portal.*).
                    </p>
                  </div>
                </Card>
              </div>
            ),
          },
          {
            id: 'features',
            label: 'Feature flags',
            content: (
              <Card
                title="Fonctionnalités"
                subtitle="Activation progressive par tenant (US-P-17) — miroir de tenant_feature_flags"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {features.map(([flag, on]) => (
                    <div
                      key={String(flag)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                    >
                      <span className="text-sm font-medium text-slate-800">{String(flag)}</span>
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                          on ? 'bg-[#0e7490]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                            on ? 'translate-x-4' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            ),
          },
          {
            id: 'users',
            label: 'Utilisateurs',
            content: (
              <Card
                title="Utilisateurs de l&apos;opérateur"
                subtitle="Création, rôles et cycle de vie (US-P-12) — les rôles sont ceux du tenant"
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                        <th className="px-3 py-2 font-medium">Nom</th>
                        <th className="px-3 py-2 font-medium">E-mail</th>
                        <th className="px-3 py-2 font-medium">Rôle</th>
                        <th className="px-3 py-2 font-medium">Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map(([name, email, role, status]) => (
                        <tr key={email} className="border-b border-slate-100 last:border-0">
                          <td className="px-3 py-2.5 font-medium text-slate-800">{name}</td>
                          <td className="px-3 py-2.5 text-slate-500">{email}</td>
                          <td className="px-3 py-2.5 text-slate-600">{role}</td>
                          <td className="px-3 py-2.5">
                            <Badge tone={status === 'actif' ? 'brand' : status === 'invite' ? 'warning' : 'neutral'}>
                              {status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}

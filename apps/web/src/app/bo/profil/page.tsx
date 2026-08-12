import { Avatar, Badge, Card } from '../../../components/ui';

const permissions = [
  ['tableau_de_bord', 'lire, exporter'],
  ['clients', 'lire, créer, modifier'],
  ['credits', 'lire, approuver, exporter'],
  ['caisse', 'lire, exécuter'],
  ['reporting', 'lire, exporter, configurer'],
  ['utilisateurs', 'lire, configurer'],
] as const;

export default function ProfilPage() {
  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Mon profil</h1>
        <p className="mt-1 text-sm text-slate-500">
          Identité, rattachement et droits d&apos;accès (SC-BO-02).
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Identité">
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <Avatar name="Mamadou Ndiaye" size="lg" />
            <div>
              <p className="font-semibold text-slate-900">Mamadou Ndiaye</p>
              <p className="text-sm text-slate-500">m.ndiaye@imf-dakar.sn</p>
            </div>
            <Badge tone="brand">Super admin opérateur</Badge>
          </div>
          <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
            {[
              ['Structure', 'Siège — IMF Dakar'],
              ['Tenant', 'DEMO · Sénégal'],
              ['Statut', 'Actif'],
              ['MFA', 'Activée'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-medium text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card
          title="Rattachement"
          subtitle="Scopage par structure (migration 0005)"
          className="lg:col-span-2"
        >
          <div className="space-y-3 text-sm">
            {[
              [
                'Siège (racine)',
                'Vue consolidée de toutes les agences — sous-arbre transitif (actors.md §2).',
              ],
              [
                'Portée',
                'Les requêtes sont scopées RLS par structure : vous ne voyez que votre sous-arbre.',
              ],
              ['Délégations', 'Aucune délégation active.'],
            ].map(([title, desc]) => (
              <div key={title} className="rounded-md border border-slate-100 bg-slate-50 p-3">
                <p className="font-medium text-slate-800">{title}</p>
                <p className="mt-0.5 text-slate-500">{desc}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Permissions" subtitle="Menu dynamique construit côté serveur (actors.md §6.1)">
        <div className="flex flex-wrap gap-2">
          {permissions.map(([module, actions]) => (
            <div key={module} className="rounded-md border border-slate-200 px-3 py-2 text-sm">
              <span className="font-medium text-slate-800">{module}</span>
              <span className="text-slate-400"> · {actions}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

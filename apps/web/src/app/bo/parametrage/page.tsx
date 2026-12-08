// Paramètres (SC-BO-paramétrage — Phases C + E) : configuration de l'opérateur,
// accessible au DG ET au super admin plateforme (RG-1 du plan). Les produits
// sont branchés sur l'API réelle /api/v1/products/* (créer, modifier, statut,
// versionnage automatique) ; en mode démo, l'état local prend le relais.
// Structures, préférences et règles métier restent interactifs en démo
// (branchement Phase E2).
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ProductVersionsModal } from '../../../components/parametrage/ProductVersionsModal';
import { RulesPanel } from '../../../components/parametrage/RulesPanel';
import { SchedulerRunsPanel } from '../../../components/parametrage/SchedulerRunsPanel';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  Select,
  type Column,
  ActionGroup,
  FactRow,
  RecordPanel,
} from '../../../components/ui';
import { DetailGrid } from '../../../components/ui/DetailGrid';
import { COUNTRIES } from '../../../components/ui/PhoneInput';
import { ApiError } from '../../../lib/api';
import {
  createProductApi,
  fetchProducts,
  setProductStatusApi,
  updateProductApi,
  type ApiProduct,
} from '../../../lib/products';
import {
  createStructureApi,
  fetchStructures,
  setStructureStatusApi,
  updateStructureApi,
  type ApiStructure,
} from '../../../lib/structures';
import {
  fetchTenant,
  fetchTenantSettings,
  updateTenant,
  updateTenantSettings,
  type TenantDetails,
} from '../../../lib/tenant-settings';

interface ProduitRow {
  id: string;
  code: string;
  nom: string;
  type: string;
  tauxValeur: number | null;
  dureeMin: number;
  dureeMax: number;
  statut: 'actif' | 'inactif';
  version: number;
}

interface StructureRow {
  id: string;
  nom: string;
  type: string;
  zone: string;
  equipe: number;
}

const TYPE_OPTIONS = [
  { value: 'credit_individuel', label: 'Crédit individuel' },
  { value: 'credit_groupe', label: 'Crédit groupe' },
  { value: 'credit_micro_entreprise', label: 'Micro-entreprise' },
  { value: 'epargne', label: 'Épargne' },
  { value: 'tontine', label: 'Tontine' },
  { value: 'compose', label: 'Composé' },
];

/** Devises proposées pour l'opérateur — le franc CFA est le défaut régional. */
const CURRENCIES = [
  { value: 'XOF', label: 'Franc CFA (XOF)' },
  { value: 'XAF', label: 'Franc CFA (XAF)' },
  { value: 'EUR', label: 'Euro (EUR)' },
  { value: 'USD', label: 'Dollar (USD)' },
  { value: 'GNF', label: 'Franc guinéen (GNF)' },
  { value: 'MAD', label: 'Dirham (MAD)' },
];

const STRUCTURE_TYPE_LABEL: Record<string, string> = {
  siege: 'Siège',
  agence: 'Agence',
  point_de_service: 'Point de service',
};

const PRODUITS_DEMO: ProduitRow[] = [
  {
    id: 'PRD-1',
    code: 'MCI-01',
    nom: 'Crédit commerce',
    type: 'credit_individuel',
    tauxValeur: 24,
    dureeMin: 1,
    dureeMax: 12,
    statut: 'actif',
    version: 1,
  },
  {
    id: 'PRD-2',
    code: 'MCI-02',
    nom: 'Micro-entreprise',
    type: 'credit_micro_entreprise',
    tauxValeur: 22,
    dureeMin: 1,
    dureeMax: 18,
    statut: 'actif',
    version: 1,
  },
  {
    id: 'PRD-3',
    code: 'GRP-01',
    nom: 'Crédit groupe',
    type: 'credit_groupe',
    tauxValeur: 20,
    dureeMin: 1,
    dureeMax: 12,
    statut: 'actif',
    version: 1,
  },
  {
    id: 'PRD-4',
    code: 'EPG-01',
    nom: 'Épargne garantie',
    type: 'epargne',
    tauxValeur: null,
    dureeMin: 6,
    dureeMax: 24,
    statut: 'inactif',
    version: 1,
  },
];

const STRUCTURES_INITIALES: StructureRow[] = [
  { id: 'ST-1', nom: 'Siège — Dakar Plateau', type: 'Siège', zone: 'Dakar', equipe: 14 },
  { id: 'ST-2', nom: 'Agence Dakar — Médina', type: 'Agence', zone: 'Dakar', equipe: 12 },
  { id: 'ST-3', nom: 'Agence Pikine', type: 'Agence', zone: 'Pikine', equipe: 9 },
  { id: 'ST-4', nom: 'Agence Thiès', type: 'Agence', zone: 'Thiès', equipe: 7 },
];

const PREFERENCES: [string, string][] = [
  ['Devise', 'FCFA (XOF)'],
  ['Pays', 'Sénégal'],
  ['Fuseau horaire', 'UTC+0 (Dakar)'],
  ['Format de date', 'JJ/MM/AAAA'],
  ['Seuil double validation', '250 000 FCFA'],
];

function tauxDisplay(row: ProduitRow): string {
  return row.tauxValeur == null ? '—' : `${row.tauxValeur} % dégressif`;
}

function dureeDisplay(row: ProduitRow): string {
  return `${row.dureeMin} à ${row.dureeMax} mois`;
}

function fromApi(p: ApiProduct): ProduitRow {
  const taux = p.parameters.taux as { mode?: string; valeur?: number } | undefined;
  const dureeMin = (p.parameters.duree_min as { v?: number } | undefined)?.v ?? 1;
  const dureeMax = (p.parameters.duree_max as { v?: number } | undefined)?.v ?? 12;
  return {
    id: p.id,
    code: p.code,
    nom: p.name,
    type: p.type,
    tauxValeur: typeof taux?.valeur === 'number' ? taux.valeur : null,
    dureeMin,
    dureeMax,
    statut: p.status === 'actif' ? 'actif' : 'inactif',
    version: p.version,
  };
}

function buildParameters(
  tauxVal: number | null,
  dMin: number,
  dMax: number
): Record<string, unknown> {
  const parameters: Record<string, unknown> = {
    duree_min: { v: dMin },
    duree_max: { v: dMax },
    echeances: { frequence: 'mensuel', amortissement: 'constant' },
  };
  if (tauxVal != null) parameters.taux = { mode: 'degressif', valeur: tauxVal };
  return parameters;
}

type ProductModal = { mode: 'create' } | { mode: 'edit' | 'version'; row: ProduitRow } | null;

export default function ParametragePage() {
  const { isDemo, permissions } = useSession();
  const canConfigure = permissions.some(
    p => p.module === 'parametrage' && p.action === 'configurer'
  );
  const [versionsFor, setVersionsFor] = useState<ProduitRow | null>(null);
  const [produitFiche, setProduitFiche] = useState<ProduitRow | null>(null);
  const [structureFiche, setStructureFiche] = useState<StructureRow | null>(null);

  const [produits, setProduits] = useState<ProduitRow[]>(isDemo ? PRODUITS_DEMO : []);
  const [structures, setStructures] = useState<StructureRow[]>(isDemo ? STRUCTURES_INITIALES : []);
  const [structuresLive, setStructuresLive] = useState(false);
  const [preferences, setPreferences] = useState<[string, string][]>(isDemo ? PREFERENCES : []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [prefDevise, setPrefDevise] = useState('XOF');
  const [prefFuseau, setPrefFuseau] = useState('UTC+0');
  const [prefSeuil, setPrefSeuil] = useState('250 000');
  const [prefBusy, setPrefBusy] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);

  // Pays et devise de l'opérateur — colonnes réelles `operator.country` /
  // `operator.base_currency` (migrées par l'API /api/v1/tenant, PAS le JSONB
  // `config`). Elles pilotent le formatage des montants dans toute l'app :
  // les laisser en dur sur « Sénégal / XOF » rendrait le paramétrage faux.
  const [tCountry, setTCountry] = useState('SN');
  const [tCurrency, setTCurrency] = useState('XOF');

  const [productModal, setProductModal] = useState<ProductModal>(null);
  const [productBusy, setProductBusy] = useState(false);
  const [productSent, setProductSent] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [nom, setNom] = useState('');
  const [type, setType] = useState('credit_individuel');
  const [taux, setTaux] = useState('');
  const [dureeMin, setDureeMin] = useState('');
  const [dureeMax, setDureeMax] = useState('');
  const [versionNote, setVersionNote] = useState('');
  const [lastVersion, setLastVersion] = useState<string | null>(null);

  const [structureModal, setStructureModal] = useState<'create' | StructureRow | null>(null);
  const [structureSent, setStructureSent] = useState(false);
  const [structureBusy, setStructureBusy] = useState(false);
  const [structureError, setStructureError] = useState<string | null>(null);
  const [structureNom, setStructureNom] = useState('');
  const [structureType, setStructureType] = useState('agence');
  const [structureZone, setStructureZone] = useState('');

  const [prefModal, setPrefModal] = useState(false);
  const [prefSent, setPrefSent] = useState(false);

  const [tenant, setTenant] = useState<TenantDetails | null>(null);
  const [tenantModal, setTenantModal] = useState(false);
  const [tenantBusy, setTenantBusy] = useState(false);
  const [tenantError, setTenantError] = useState<string | null>(null);
  const [tenantSent, setTenantSent] = useState(false);
  const [tLegalName, setTLegalName] = useState('');
  const [tSigle, setTSigle] = useState('');
  const [tCity, setTCity] = useState('');
  const [tRegion, setTRegion] = useState('');
  const [tAddress, setTAddress] = useState('');
  const [tContactPhone, setTContactPhone] = useState('');
  const [tContactEmail, setTContactEmail] = useState('');
  const [tWebsite, setTWebsite] = useState('');
  const [tDirectorName, setTDirectorName] = useState('');
  const [tLogoUrl, setTLogoUrl] = useState('');
  const [tPrimaryColor, setTPrimaryColor] = useState('');

  // Branchement API (Phase E1/E2 + S2.3 + 0046) — hors mode démo : produits, structures
  // , paramètres et fiche opérateur viennent du serveur.
  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    Promise.all([
      fetchProducts(),
      fetchTenantSettings(),
      fetchStructures(),
      fetchTenant().catch(() => null),
    ])
      .then(([list, settings, structs, t]) => {
        if (cancelled) return;
        setProduits(list.map(fromApi));
        setStructures(
          structs.map((s: ApiStructure) => ({
            id: s.id,
            nom: s.name,
            type:
              s.type === 'siege'
                ? 'Siège'
                : s.type === 'point_de_service'
                  ? 'Point de service'
                  : 'Agence',
            zone: s.zone ?? '—',
            equipe: 0,
          }))
        );
        setStructuresLive(true);
        const devise = typeof settings.devise === 'string' ? settings.devise : 'XOF';
        const fuseau = typeof settings.fuseau === 'string' ? settings.fuseau : 'UTC+0';
        const seuil =
          typeof settings.seuil_double_validation === 'string'
            ? settings.seuil_double_validation
            : '250 000';
        setPrefDevise(devise);
        setPrefFuseau(fuseau);
        setPrefSeuil(seuil);
        setPreferences([
          ['Devise', devise === 'XOF' ? 'FCFA (XOF)' : devise],
          [
            'Pays',
            typeof settings.pays === 'string' && settings.pays
              ? settings.pays
              : (COUNTRIES.find(c => c.code === (t?.country ?? 'SN'))?.name ?? 'Sénégal'),
          ],
          ['Fuseau horaire', fuseau],
          ['Format de date', 'JJ/MM/AAAA'],
          ['Seuil double validation', `${seuil} FCFA`],
        ]);
        if (t) {
          const td = t;
          setTenant(td);
          setTCountry(td.country ?? 'SN');
          setTCurrency(td.baseCurrency ?? 'XOF');
          setTLegalName(td.legalName ?? td.name ?? '');
          setTSigle(td.sigle ?? '');
          setTCity(td.city ?? '');
          setTRegion(td.region ?? '');
          setTAddress(td.headquartersAddress ?? '');
          setTContactPhone(td.contactPhone ?? '');
          setTContactEmail(td.contactEmail ?? '');
          setTWebsite(td.website ?? '');
          setTDirectorName(td.directorName ?? '');
          setTLogoUrl(td.logoUrl ?? '');
          setTPrimaryColor(td.primaryColor ?? '#8B5CF6');
        }
      })
      .catch(err => {
        setLoadError(
          err instanceof ApiError ? err.message : 'Paramètres indisponibles — réessayez plus tard.'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const savePreferences = async () => {
    setPrefBusy(true);
    setPrefError(null);
    try {
      if (!isDemo) {
        await updateTenantSettings({
          devise: prefDevise,
          fuseau: prefFuseau,
          seuil_double_validation: prefSeuil,
        });
        setPreferences([
          ['Devise', prefDevise === 'XOF' ? 'FCFA (XOF)' : prefDevise],
          ['Pays', COUNTRIES.find(c => c.code === tCountry)?.name ?? tCountry],
          ['Fuseau horaire', prefFuseau],
          ['Format de date', 'JJ/MM/AAAA'],
          ['Seuil double validation', `${prefSeuil} FCFA`],
        ]);
      }
      setPrefSent(true);
      setTimeout(() => setPrefModal(false), 1400);
    } catch (err) {
      setPrefError(
        err instanceof ApiError ? err.message : 'Enregistrement impossible — réessayez.'
      );
    } finally {
      setPrefBusy(false);
    }
  };

  const saveTenant = async () => {
    setTenantBusy(true);
    setTenantError(null);
    try {
      if (!isDemo) {
        const updated = await updateTenant({
          // Pays et devise : colonnes operator.country / base_currency.
          country: tCountry,
          baseCurrency: tCurrency,
          legalName: tLegalName || undefined,
          sigle: tSigle || undefined,
          city: tCity || undefined,
          region: tRegion || undefined,
          headquartersAddress: tAddress || undefined,
          contactPhone: tContactPhone || undefined,
          contactEmail: tContactEmail || undefined,
          website: tWebsite || undefined,
          directorName: tDirectorName || undefined,
          logoUrl: tLogoUrl || undefined,
          primaryColor: tPrimaryColor || undefined,
        });
        setTenant(updated);
        setTenantSent(true);
        setTimeout(() => setTenantModal(false), 1400);
      } else {
        setTenantSent(true);
        setTimeout(() => setTenantModal(false), 1400);
      }
    } catch (err) {
      setTenantError(
        err instanceof ApiError ? err.message : 'Enregistrement impossible — réessayez.'
      );
    } finally {
      setTenantBusy(false);
    }
  };

  const openProductModal = (m: ProductModal) => {
    setProductModal(m);
    setProductSent(false);
    setProductError(null);
    setVersionNote('');
    setLastVersion(null);
    if (m?.mode === 'create') {
      setCode('');
      setNom('');
      setType('credit_individuel');
      setTaux('');
      setDureeMin('1');
      setDureeMax('12');
    } else if (m && m.mode === 'edit') {
      setCode(m.row.code);
      setNom(m.row.nom);
      setType(m.row.type);
      setTaux(m.row.tauxValeur == null ? '' : String(m.row.tauxValeur));
      setDureeMin(String(m.row.dureeMin));
      setDureeMax(String(m.row.dureeMax));
    }
  };

  const saveProduct = async () => {
    if (!productModal) return;
    setProductBusy(true);
    setProductError(null);
    const tauxVal = taux.trim() === '' ? null : Number(taux);
    const dMin = Number(dureeMin) || 1;
    const dMax = Number(dureeMax) || 12;
    try {
      if (productModal.mode === 'create') {
        if (isDemo) {
          setProduits(prev => [
            ...prev,
            {
              id: `PRD-${prev.length + 1}`,
              code: code || `PRD-${prev.length + 1}`,
              nom: nom || 'Nouveau produit',
              type,
              tauxValeur: tauxVal,
              dureeMin: dMin,
              dureeMax: dMax,
              statut: 'actif',
              version: 1,
            },
          ]);
        } else {
          const created = await createProductApi({
            code: code || `PRD-${Date.now()}`,
            name: nom,
            type,
            parameters: buildParameters(tauxVal, dMin, dMax),
          });
          setProduits(prev => [...prev, fromApi(created)]);
        }
      } else if (productModal.mode === 'edit') {
        if (isDemo) {
          setProduits(prev =>
            prev.map(p =>
              p.id === productModal.row.id
                ? {
                    ...p,
                    code: code || p.code,
                    nom: nom || p.nom,
                    type,
                    tauxValeur: tauxVal,
                    dureeMin: dMin,
                    dureeMax: dMax,
                  }
                : p
            )
          );
        } else {
          const updated = await updateProductApi(productModal.row.id, {
            name: nom || productModal.row.nom,
            parameters: buildParameters(tauxVal, dMin, dMax),
          });
          setProduits(prev => prev.map(p => (p.id === productModal.row.id ? fromApi(updated) : p)));
        }
      } else {
        // Versionner : l'API incrémente la version à chaque modification.
        if (!isDemo) {
          const versioned = await updateProductApi(productModal.row.id, {
            reason: versionNote.trim() || undefined,
            name: productModal.row.nom,
            parameters: buildParameters(
              productModal.row.tauxValeur,
              productModal.row.dureeMin,
              productModal.row.dureeMax
            ),
          });
          setLastVersion(`V${versioned.version}`);
          setProduits(prev =>
            prev.map(p => (p.id === productModal.row.id ? fromApi(versioned) : p))
          );
        } else {
          setLastVersion('V2');
        }
      }
      setProductSent(true);
      setTimeout(() => setProductModal(null), 1400);
    } catch (err) {
      setProductError(
        err instanceof ApiError ? err.message : 'Enregistrement impossible — réessayez.'
      );
    } finally {
      setProductBusy(false);
    }
  };

  const toggleProduit = async (row: ProduitRow) => {
    const next = row.statut === 'actif' ? 'suspendu' : 'actif';
    if (isDemo) {
      setProduits(prev =>
        prev.map(p =>
          p.id === row.id ? { ...p, statut: p.statut === 'actif' ? 'inactif' : 'actif' } : p
        )
      );
      return;
    }
    try {
      const updated = await setProductStatusApi(row.id, next);
      setProduits(prev => prev.map(p => (p.id === row.id ? fromApi(updated) : p)));
    } catch {
      // statut inchangé si l'API refuse
    }
  };

  const openStructureModal = (m: 'create' | StructureRow) => {
    setStructureModal(m);
    setStructureSent(false);
    setStructureNom(m === 'create' ? '' : m.nom);
    setStructureType(m === 'create' ? 'agence' : m.type.toLowerCase());
    setStructureZone(m === 'create' ? '' : m.zone);
  };

  const saveStructure = async () => {
    setStructureBusy(true);
    setStructureError(null);
    try {
      if (!isDemo && structuresLive) {
        const type =
          structureType === 'siege'
            ? 'siege'
            : structureType === 'point_de_service'
              ? 'point_de_service'
              : 'agence';
        if (structureModal === 'create') {
          const created = await createStructureApi({
            name: structureNom || 'Nouvelle structure',
            type,
            zone: structureZone || undefined,
          });
          setStructures(prev => [
            ...prev,
            {
              id: created.id,
              nom: created.name,
              type:
                created.type === 'siege'
                  ? 'Siège'
                  : created.type === 'point_de_service'
                    ? 'Point de service'
                    : 'Agence',
              zone: created.zone ?? '—',
              equipe: 0,
            },
          ]);
        } else if (structureModal) {
          const updated = await updateStructureApi(structureModal.id, {
            name: structureNom || undefined,
            type,
            zone: structureZone || undefined,
          });
          setStructures(prev =>
            prev.map(s =>
              s.id === structureModal.id
                ? {
                    ...s,
                    nom: updated.name,
                    type:
                      updated.type === 'siege'
                        ? 'Siège'
                        : updated.type === 'point_de_service'
                          ? 'Point de service'
                          : 'Agence',
                    zone: updated.zone ?? '—',
                  }
                : s
            )
          );
        }
      } else if (structureModal === 'create') {
        setStructures(prev => [
          ...prev,
          {
            id: `ST-${prev.length + 1}`,
            nom: structureNom || 'Nouvelle structure',
            type:
              structureType === 'siege'
                ? 'Siège'
                : structureType === 'point_de_service'
                  ? 'Point de service'
                  : 'Agence',
            zone: structureZone || '—',
            equipe: 0,
          },
        ]);
      } else if (structureModal) {
        setStructures(prev =>
          prev.map(s =>
            s.id === structureModal.id
              ? {
                  ...s,
                  nom: structureNom || s.nom,
                  type:
                    structureType === 'siege'
                      ? 'Siège'
                      : structureType === 'point_de_service'
                        ? 'Point de service'
                        : 'Agence',
                  zone: structureZone || s.zone,
                }
              : s
          )
        );
      }
      setStructureSent(true);
      setTimeout(() => setStructureModal(null), 1400);
    } catch (err) {
      setStructureError(
        err instanceof ApiError ? err.message : 'Enregistrement impossible — réessayez.'
      );
    } finally {
      setStructureBusy(false);
    }
  };

  const closeStructure = async (row: StructureRow) => {
    if (!isDemo && structuresLive) {
      try {
        await setStructureStatusApi(row.id, 'fermee', 'Fermée depuis les paramètres.');
        setStructures(prev => prev.filter(s => s.id !== row.id));
      } catch {
        // statut inchangé si l'API refuse
      }
    } else {
      setStructures(prev => prev.filter(s => s.id !== row.id));
    }
  };

  const produitColumns: Column<ProduitRow>[] = [
    {
      key: 'code',
      header: 'Code',
      render: row => <span className="tabular text-xs">{row.code}</span>,
    },
    {
      key: 'nom',
      header: 'Produit',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    { key: 'taux', header: 'Taux', render: row => tauxDisplay(row) },
    { key: 'duree', header: 'Durée', render: row => dureeDisplay(row) },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={row.statut === 'actif' ? 'success' : 'neutral'}>
          {row.statut === 'actif' ? `Actif · V${row.version}` : `Suspendu · V${row.version}`}
        </Badge>
      ),
    },
  ];

  const structureColumns: Column<StructureRow>[] = [
    {
      key: 'nom',
      header: 'Structure',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    { key: 'type', header: 'Type', render: row => STRUCTURE_TYPE_LABEL[row.type] ?? row.type },
    { key: 'zone', header: 'Zone', render: row => row.zone },
    {
      key: 'equipe',
      header: 'Équipe',
      align: 'center',
      render: row => (row.equipe > 0 ? row.equipe + ' pers.' : '—'),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · IMF Dakar"
        title="Paramètres"
        description={
          <>
            Configuration de l&apos;opérateur — produits, structures, préférences et règles métier
            (accessible au directeur et au super admin).{' '}
            {isDemo ? 'Mode démo : données fictives.' : 'Données synchronisées avec l’API.'}
          </>
        }
      />

      {loadError ? (
        <p className="border-danger-bg bg-danger-bg/40 text-danger rounded-xl border px-4 py-3 text-sm">
          {loadError}
        </p>
      ) : null}

      <Card
        title="Mon Opérateur"
        subtitle={
          tenant
            ? `${tenant.code} · ${tenant.name}${tenant.city ? ` · ${tenant.city}` : ''}`
            : 'Identité, contact et branding de votre institution'
        }
        actions={
          <Button size="sm" variant="secondary" onClick={() => setTenantModal(true)}>
            Modifier
          </Button>
        }
      >
        {tenant ? (
          <DetailGrid
            items={[
              ['Nom légal', tenant.legalName ?? tenant.name ?? '—'],
              ['Sigle', tenant.sigle ?? '—'],
              ['Ville / Région', [tenant.city, tenant.region].filter(Boolean).join(' · ') || '—'],
              ['Adresse', tenant.headquartersAddress ?? '—'],
              ['Téléphone', tenant.contactPhone ?? '—'],
              ['Email', tenant.contactEmail ?? '—'],
              ['Site web', tenant.website ?? '—'],
              ['Directeur', tenant.directorName ?? '—'],
              ['Logo', tenant.logoUrl ? tenant.logoUrl : '—'],
              ['Couleur principale', tenant.primaryColor ?? '—'],
            ]}
          />
        ) : (
          <p className="text-muted text-sm">
            {isDemo ? 'Données fictives — IMF Dakar (démo).' : 'Chargement…'}
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Produits de crédit"
          subtitle="Paramètres et frais par produit — versions sans casser les contrats"
          actions={
            <Button size="sm" onClick={() => openProductModal({ mode: 'create' })}>
              Nouveau produit
            </Button>
          }
        >
          <DataTable
            columns={produitColumns}
            data={produits}
            rowKey={r => r.id}
            onRowClick={row => setProduitFiche(row)}
          />
        </Card>

        <Card
          title="Structures"
          subtitle="Siège et agences de l'opérateur"
          actions={
            <Button size="sm" variant="secondary" onClick={() => openStructureModal('create')}>
              Ajouter une structure
            </Button>
          }
        >
          <DataTable
            columns={structureColumns}
            data={structures}
            rowKey={r => r.id}
            onRowClick={row => setStructureFiche(row)}
          />
        </Card>
      </div>

      {produitFiche ? (
        <RecordPanel
          open
          onClose={() => setProduitFiche(null)}
          title={produitFiche.nom}
          subtitle={`${produitFiche.code} · version ${produitFiche.version}`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <dl>
                  <FactRow label="Code">{produitFiche.code}</FactRow>
                  <FactRow label="Type">
                    {TYPE_OPTIONS.find(o => o.value === produitFiche.type)?.label ??
                      produitFiche.type}
                  </FactRow>
                  <FactRow label="Taux">
                    {produitFiche.tauxValeur == null ? '—' : `${produitFiche.tauxValeur} %`}
                  </FactRow>
                  <FactRow label="Durée">
                    {produitFiche.dureeMin} à {produitFiche.dureeMax} mois
                  </FactRow>
                  <FactRow label="Statut">
                    <Badge tone={produitFiche.statut === 'actif' ? 'success' : 'neutral'}>
                      {produitFiche.statut === 'actif' ? 'Actif' : 'Suspendu'}
                    </Badge>
                  </FactRow>
                </dl>
              ),
            },
            {
              id: 'versions',
              label: 'Versions',
              content: (
                <div className="space-y-4">
                  <p className="text-muted text-sm">
                    Chaque modification crée une version. Les contrats en cours gardent la version
                    qui les a créés.
                  </p>
                  {!isDemo ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const target = produitFiche;
                        setProduitFiche(null);
                        setVersionsFor(target);
                      }}
                    >
                      Ouvrir l’historique des versions
                    </Button>
                  ) : (
                    <p className="text-muted text-sm">
                      Historique disponible avec des données réelles.
                    </p>
                  )}
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <ActionGroup
                  title="Produit"
                  items={[
                    {
                      label: 'Modifier les paramètres',
                      description: 'Taux, durées, frais. Enregistré comme nouvelle version.',
                      onClick: () => {
                        const target = produitFiche;
                        setProduitFiche(null);
                        openProductModal({ mode: 'edit', row: target });
                      },
                    },
                    {
                      label: 'Créer une version',
                      description: 'Prépare un changement sans l’appliquer aux contrats existants.',
                      onClick: () => {
                        const target = produitFiche;
                        setProduitFiche(null);
                        openProductModal({ mode: 'version', row: target });
                      },
                    },
                    {
                      label:
                        produitFiche.statut === 'actif'
                          ? 'Suspendre le produit'
                          : 'Réactiver le produit',
                      description:
                        produitFiche.statut === 'actif'
                          ? 'Le produit n’est plus proposé aux nouvelles demandes.'
                          : 'Le produit est de nouveau proposé aux demandes.',
                      tone: produitFiche.statut === 'actif' ? 'danger' : 'neutral',
                      onClick: () => {
                        const target = produitFiche;
                        setProduitFiche(null);
                        void toggleProduit(target);
                      },
                    },
                  ]}
                />
              ),
            },
          ]}
        />
      ) : null}

      {structureFiche ? (
        <RecordPanel
          open
          onClose={() => setStructureFiche(null)}
          title={structureFiche.nom}
          subtitle={`${STRUCTURE_TYPE_LABEL[structureFiche.type] ?? structureFiche.type} · ${structureFiche.zone}`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <dl>
                  <FactRow label="Type">
                    {STRUCTURE_TYPE_LABEL[structureFiche.type] ?? structureFiche.type}
                  </FactRow>
                  <FactRow label="Zone">{structureFiche.zone}</FactRow>
                  <FactRow label="Équipe">
                    {structureFiche.equipe > 0 ? `${structureFiche.equipe} personne(s)` : 'Aucune'}
                  </FactRow>
                </dl>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <ActionGroup
                  title="Structure"
                  items={[
                    {
                      label: 'Modifier la structure',
                      description: 'Nom, type, zone et responsable.',
                      onClick: () => {
                        const target = structureFiche;
                        setStructureFiche(null);
                        openStructureModal(target);
                      },
                    },
                    {
                      label: 'Fermer la structure',
                      description: 'La structure n’accepte plus de dossiers. Un motif est demandé.',
                      tone: 'danger',
                      onClick: () => {
                        const target = structureFiche;
                        setStructureFiche(null);
                        void closeStructure(target);
                      },
                    },
                  ]}
                />
              ),
            },
          ]}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Préférences générales"
          subtitle="Devise, fuseau, formats"
          actions={
            <Button size="sm" variant="secondary" onClick={() => setPrefModal(true)}>
              Modifier
            </Button>
          }
        >
          <DetailGrid items={preferences} />
        </Card>

        <RulesPanel
          isDemo={isDemo}
          canConfigure={canConfigure}
          products={produits.map(p => ({ id: p.id, name: p.nom }))}
          structures={structures.map(st => ({ id: st.id, name: st.nom }))}
        />
      </div>

      <SchedulerRunsPanel isDemo={isDemo} />

      {/* Modale produit (créer / modifier / versionner) */}
      <Modal
        open={productModal !== null}
        onClose={() => setProductModal(null)}
        title={
          productModal?.mode === 'create'
            ? 'Nouveau produit'
            : productModal?.mode === 'version'
              ? `Nouvelle version — ${productModal.row.nom}`
              : `Modifier — ${productModal?.mode === 'edit' ? productModal.row.nom : ''}`
        }
        description={
          productModal?.mode === 'version'
            ? isDemo
              ? 'Version V2 de démonstration.'
              : 'La version est incrémentée automatiquement par l’API — les contrats existants restent sur l’ancienne version.'
            : 'Le catalogue est configurable par le directeur et le super admin.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setProductModal(null)}>
              Annuler
            </Button>
            <Button
              disabled={(productModal?.mode !== 'version' && !nom.trim()) || productBusy}
              isLoading={productBusy}
              onClick={() => void saveProduct()}
            >
              {productModal?.mode === 'version' ? 'Créer la version' : 'Enregistrer'}
            </Button>
          </>
        }
      >
        {productModal ? (
          <div className="space-y-4">
            {productError ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {productError}
              </p>
            ) : null}
            {productSent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
              >
                {productModal.mode === 'version'
                  ? `Version ${lastVersion ?? 'suivante'} créée pour ${productModal.row.nom} — contrats existants conservés.`
                  : productModal.mode === 'create'
                    ? 'Produit créé — disponible pour les prochaines demandes.'
                    : 'Produit modifié — changement tracé dans l’audit.'}
              </p>
            ) : null}
            {productModal.mode === 'version' ? (
              <div className="space-y-4">
                <DetailGrid
                  items={[
                    ['Produit', productModal.row.nom],
                    ['Version actuelle', `V${productModal.row.version}`],
                    ['Taux actuel', tauxDisplay(productModal.row)],
                    ['Durée actuelle', dureeDisplay(productModal.row)],
                  ]}
                />
                <Input
                  label="Note de version"
                  placeholder="ex. Ajustement du taux au 01/09/2026…"
                  value={versionNote}
                  onChange={e => setVersionNote(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Code"
                    placeholder="ex. MCI-03"
                    value={code}
                    onChange={e => setCode(e.target.value)}
                  />
                  <Input
                    label="Nom du produit"
                    placeholder="ex. Crédit équipement"
                    value={nom}
                    onChange={e => setNom(e.target.value)}
                  />
                </div>
                <Select
                  label="Type"
                  value={type}
                  onChange={e => setType(e.target.value)}
                  options={TYPE_OPTIONS}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Input
                    label="Taux (%)"
                    type="number"
                    min={0}
                    value={taux}
                    onChange={e => setTaux(e.target.value)}
                    placeholder={type === 'epargne' ? '—' : '24'}
                    hint={type === 'epargne' ? 'Sans taux' : 'Dégressif'}
                  />
                  <Input
                    label="Durée min (mois)"
                    type="number"
                    min={1}
                    value={dureeMin}
                    onChange={e => setDureeMin(e.target.value)}
                  />
                  <Input
                    label="Durée max (mois)"
                    type="number"
                    min={1}
                    value={dureeMax}
                    onChange={e => setDureeMax(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Modale structure */}
      <Modal
        open={structureModal !== null}
        onClose={() => setStructureModal(null)}
        title={
          structureModal === 'create'
            ? 'Ajouter une structure'
            : structureModal
              ? `Modifier — ${structureModal.nom}`
              : ''
        }
        description="Le rattachement des équipes se fait depuis Utilisateurs."
        footer={
          <>
            <Button variant="secondary" onClick={() => setStructureModal(null)}>
              Annuler
            </Button>
            <Button
              disabled={!structureNom.trim() || structureBusy}
              isLoading={structureBusy}
              onClick={() => void saveStructure()}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {structureError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {structureError}
            </p>
          ) : null}
          {structureSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Structure enregistrée — changement tracé dans l&apos;audit.
            </p>
          ) : null}
          <Input
            label="Nom"
            placeholder="ex. Agence Kaolack"
            value={structureNom}
            onChange={e => setStructureNom(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Type"
              value={structureType}
              onChange={e => setStructureType(e.target.value)}
              options={[
                { value: 'siege', label: 'Siège' },
                { value: 'agence', label: 'Agence' },
                { value: 'point_de_service', label: 'Point de service' },
              ]}
            />
            <Input
              label="Zone"
              placeholder="ex. Kaolack"
              value={structureZone}
              onChange={e => setStructureZone(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Modale préférences */}
      <Modal
        open={prefModal}
        onClose={() => setPrefModal(false)}
        title="Modifier les préférences générales"
        description="Ces valeurs s'appliquent à tout l'opérateur."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPrefModal(false)}>
              Annuler
            </Button>
            <Button isLoading={prefBusy} onClick={() => void savePreferences()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {prefError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {prefError}
            </p>
          ) : null}
          {prefSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Préférences enregistrées —{' '}
              {isDemo ? 'audit tracé.' : 'synchronisées avec le serveur.'}
            </p>
          ) : null}
          <Select
            label="Devise"
            value={prefDevise}
            onChange={e => setPrefDevise(e.target.value)}
            options={[
              { value: 'XOF', label: 'XOF — Franc CFA' },
              { value: 'XAF', label: 'XAF — Franc CFA' },
              { value: 'GNF', label: 'GNF — Franc guinéen' },
            ]}
          />
          <Select
            label="Fuseau horaire"
            value={prefFuseau}
            onChange={e => setPrefFuseau(e.target.value)}
            options={[
              { value: 'UTC+0', label: 'UTC+0 (Dakar)' },
              { value: 'UTC+1', label: 'UTC+1' },
            ]}
          />
          <Input
            label="Seuil de double validation"
            prefix="FCFA"
            value={prefSeuil}
            onChange={e => setPrefSeuil(e.target.value)}
          />
        </div>
      </Modal>

      <ProductVersionsModal
        open={versionsFor !== null}
        onClose={() => setVersionsFor(null)}
        productId={versionsFor?.id ?? null}
        productName={versionsFor?.nom ?? ''}
      />

      {/* Modale Mon Opérateur (0046) */}
      <Modal
        open={tenantModal}
        onClose={() => setTenantModal(false)}
        title="Modifier Mon Opérateur"
        description="Identité, contact et branding — visible par vos équipes et la console plateforme."
        footer={
          <>
            <Button variant="secondary" onClick={() => setTenantModal(false)}>
              Annuler
            </Button>
            <Button isLoading={tenantBusy} onClick={() => void saveTenant()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {tenantError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {tenantError}
            </p>
          ) : null}
          {tenantSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Opérateur mis à jour — audit tracé.
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Nom légal"
              placeholder="IMF Rubycorp SA"
              value={tLegalName}
              onChange={e => setTLegalName(e.target.value)}
            />
            <Input
              label="Sigle"
              placeholder="RC"
              value={tSigle}
              onChange={e => setTSigle(e.target.value)}
            />
            <Select
              label="Pays"
              options={COUNTRIES.map(c => ({ value: c.code, label: `${c.name} (${c.code})` }))}
              value={tCountry}
              onChange={e => setTCountry(e.target.value)}
              hint="Le pays d'implantation de l'opérateur. Détermine l'indicatif et la devise proposée."
            />
            <Select
              label="Devise de référence"
              options={CURRENCIES}
              value={tCurrency}
              onChange={e => setTCurrency(e.target.value)}
              hint="Utilisée pour l'affichage des montants dans tout le back-office."
            />
            <Input
              label="Ville"
              placeholder="Dakar"
              value={tCity}
              onChange={e => setTCity(e.target.value)}
            />
            <Input
              label="Région"
              placeholder="Dakar"
              value={tRegion}
              onChange={e => setTRegion(e.target.value)}
            />
          </div>
          <Input
            label="Adresse du siège"
            placeholder="123 Avenue Cheikh Anta Diop"
            value={tAddress}
            onChange={e => setTAddress(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Téléphone"
              placeholder="+221 77 123 45 67"
              value={tContactPhone}
              onChange={e => setTContactPhone(e.target.value)}
            />
            <Input
              label="Email de contact"
              placeholder="contact@rubycorp.sn"
              value={tContactEmail}
              onChange={e => setTContactEmail(e.target.value)}
            />
            <Input
              label="Site web"
              placeholder="https://rubycorp.sn"
              value={tWebsite}
              onChange={e => setTWebsite(e.target.value)}
            />
            <Input
              label="Directeur"
              placeholder="Mamadou Ndiaye"
              value={tDirectorName}
              onChange={e => setTDirectorName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Logo URL"
              placeholder="https://cdn.rubycorp.sn/logo.png"
              value={tLogoUrl}
              onChange={e => setTLogoUrl(e.target.value)}
              hint="URL S3/CDN du logo (upload à venir)"
            />
            <Input
              label="Couleur principale"
              placeholder="#8B5CF6"
              value={tPrimaryColor}
              onChange={e => setTPrimaryColor(e.target.value)}
              hint="Hex #RRGGBB"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

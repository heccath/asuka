// Historique et comparaison des versions d'un produit (D9) — snapshots immuables
// servis par GET /api/v1/products/:id/versions et /versions/compare.
'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  describeChangePath,
  fetchProductComparison,
  fetchProductVersions,
  formatChangeValue,
  type ApiProductComparison,
  type ApiProductVersion,
} from '../../lib/products';
import { Badge, Button, Modal, Select } from '../ui';

export interface ProductVersionsModalProps {
  open: boolean;
  onClose: () => void;
  productId: string | null;
  productName: string;
}

const KIND_LABEL = { ajoute: 'Ajouté', supprime: 'Supprimé', modifie: 'Modifié' } as const;
const KIND_TONE = { ajoute: 'success', supprime: 'danger', modifie: 'info' } as const;

function VersionsBody({ productId }: { productId: string }) {
  const [versions, setVersions] = useState<ApiProductVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [comparison, setComparison] = useState<ApiProductComparison | null>(null);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchProductVersions(productId)
      .then(list => {
        if (cancelled) return;
        setVersions(list);
        if (list.length >= 2) {
          setTo(String(list[0].version));
          setFrom(String(list[1].version));
        } else {
          setFrom('');
          setTo('');
        }
      })
      .catch(err => {
        if (!cancelled)
          setError(err instanceof ApiError ? err.message : 'Historique indisponible.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productId]);

  const compare = async () => {
    setComparing(true);
    setError(null);
    try {
      setComparison(await fetchProductComparison(productId, Number(from), Number(to)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Comparaison impossible.');
    } finally {
      setComparing(false);
    }
  };

  const options = versions.map(v => ({ value: String(v.version), label: `Version ${v.version}` }));

  return (
    <div className="space-y-5">
      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
      {loading ? <p className="text-muted text-sm">Chargement…</p> : null}

      <ol className="space-y-2" aria-label="Historique des versions">
        {versions.map(v => (
          <li key={v.version} className="border-hairline rounded-xl border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                Version {v.version} · {v.snapshot.name}
              </span>
              <span className="text-muted text-xs">
                {new Date(v.createdAt).toLocaleString('fr-FR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </span>
            </div>
            <p className="text-muted mt-1">
              {v.reason ?? 'Sans motif'}
              {v.reconstituted ? ' · reconstituée' : ''}
            </p>
          </li>
        ))}
      </ol>

      {versions.length >= 2 ? (
        <section aria-label="Comparaison" className="space-y-3">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Select
              label="De"
              value={from}
              onChange={e => setFrom(e.target.value)}
              options={options}
            />
            <Select label="À" value={to} onChange={e => setTo(e.target.value)} options={options} />
            <Button isLoading={comparing} onClick={() => void compare()}>
              Comparer
            </Button>
          </div>
          {comparison ? (
            comparison.changes.length === 0 ? (
              <p className="text-muted text-sm">Aucune différence entre ces deux versions.</p>
            ) : (
              <ul className="space-y-2" aria-label="Différences">
                {comparison.changes.map(c => (
                  <li key={c.path} className="border-hairline rounded-xl border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={KIND_TONE[c.kind]}>{KIND_LABEL[c.kind]}</Badge>
                      <span className="font-medium">{describeChangePath(c.path)}</span>
                    </div>
                    <p className="text-muted mt-1 break-words">
                      {formatChangeValue(c.before)} → {formatChangeValue(c.after)}
                    </p>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function ProductVersionsModal({
  open,
  onClose,
  productId,
  productName,
}: ProductVersionsModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Versions — ${productName}`}
      description="Chaque version est un instantané immuable ; les contrats restent sur la version signée."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fermer
        </Button>
      }
    >
      {open && productId ? <VersionsBody key={productId} productId={productId} /> : null}
    </Modal>
  );
}

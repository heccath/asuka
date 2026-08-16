// Client caisses (test direction) — branchement de la gestion des caisses sur
// l'API réelle /api/v1/cash/* :
//   GET  /api/v1/cash/registers  (caisse.lire)
//   POST /api/v1/cash/registers  (caisse.creer — DG)
// Une caisse est rattachée à une agence (structure_id) — création depuis la
// page /bo/agences.
import { apiFetch } from './api';

export interface ApiCashRegister {
  id: string;
  name: string;
  type: string;
  structureId: string;
  status: string;
  fundFloor: string;
  cashCap: string;
  opCap: string;
}

export async function fetchCashRegisters(): Promise<ApiCashRegister[]> {
  const res = await apiFetch<{ registers: ApiCashRegister[] }>('/api/v1/cash/registers');
  return res.registers;
}

export async function createCashRegisterApi(input: {
  name: string;
  structureId: string;
  fundFloor?: number;
  cashCap?: number;
  opCap?: number;
}): Promise<ApiCashRegister> {
  const res = await apiFetch<{ register: ApiCashRegister }>('/api/v1/cash/registers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.register;
}

import type { Standard } from '@/types/scheme';
import { usesBase } from './formula';

export function verifiedRanking(standard: Standard) {
  const base = standard.mode === 'formula' && usesBase(standard.tree) ? standard.baseStandard : standard;
  return base?.mode === 'rank' && base.rankSource === 'verifiedList' ? base.verifiedRank : undefined;
}

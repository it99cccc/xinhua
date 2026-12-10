import type { CoefficientDraft, CoefficientMode, Control, Scheme } from '@/types/scheme';

function writeDrafts(scheme: Scheme, rewardId: string, drafts: Record<string, CoefficientDraft>) {
  if (Object.keys(drafts).length) {
    (scheme.rewardCoefficientDrafts ??= {})[rewardId] = drafts;
  } else if (scheme.rewardCoefficientDrafts) {
    delete scheme.rewardCoefficientDrafts[rewardId];
    if (!Object.keys(scheme.rewardCoefficientDrafts).length) delete scheme.rewardCoefficientDrafts;
  }
}

export function switchCoefficientMode(scheme: Scheme, rewardId: string, controlId: string, mode: CoefficientMode, newGroupId: string) {
  const reward = scheme.rewards.find(item => item.id === rewardId);
  const control = reward?.controls.find(item => item.id === controlId);
  if (control?.type !== 'coefficient' || mode === (control.when ? 'when' : 'table')) return;

  const drafts = { ...scheme.rewardCoefficientDrafts?.[rewardId] };
  const saved = drafts[controlId];
  delete drafts[controlId];
  if (mode === 'table') {
    if (control.when && (control.when.items.length || control.when.label?.trim() || (control.value != null && control.value !== 1))) {
      drafts[controlId] = { mode: 'when', when: control.when, value: control.value };
    }
    control.table = saved?.mode === 'table' ? saved.table : [];
    control.keyRef = saved?.mode === 'table' ? saved.keyRef : undefined;
    control.targetId = saved?.mode === 'table' ? saved.targetId : undefined;
    delete control.when;
    delete control.value;
  } else {
    if (control.table?.length || control.keyRef) {
      drafts[controlId] = { mode: 'table', table: control.table ?? [], keyRef: control.keyRef, ...(control.targetId ? { targetId: control.targetId } : {}) };
    }
    control.when = saved?.mode === 'when' ? saved.when : { id: newGroupId, logic: 'and', items: [] };
    control.value = saved?.mode === 'when' ? saved.value : control.value ?? 1;
    delete control.table;
    delete control.keyRef;
    delete control.targetId;
  }
  writeDrafts(scheme, rewardId, drafts);
}

export function replaceRewardControls(scheme: Scheme, rewardId: string, controls: Control[]) {
  const reward = scheme.rewards.find(item => item.id === rewardId);
  if (!reward) return;
  reward.controls = controls;
  const drafts = scheme.rewardCoefficientDrafts?.[rewardId];
  if (!drafts) return;
  const ids = new Set(controls.filter(control => control.type === 'coefficient').map(control => control.id));
  writeDrafts(scheme, rewardId, Object.fromEntries(Object.entries(drafts).filter(([id]) => ids.has(id))));
}

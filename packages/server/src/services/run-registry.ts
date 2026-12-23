const cancelledRunIds = new Set<string>();

export function markRunCancelled(runId: string): void {
  cancelledRunIds.add(runId);
}

export function isRunCancelled(runId: string): boolean {
  return cancelledRunIds.has(runId);
}

export function clearRunCancellation(runId: string): void {
  cancelledRunIds.delete(runId);
}


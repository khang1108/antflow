
export function extractEvidencePills(evidence: Record<string, unknown> | undefined): string[] {
  if(!evidence) return [];
  const pills: string[] = [];
  if(typeof evidence.raceBurstCount === 'number' && evidence.raceBurstCount > 0) {
    pills.push(`burst ×${evidence.raceBurstCount}`);
  }
  if(typeof evidence.distinctTargets === 'number' && evidence.distinctTargets > 0) {
    pills.push(`${evidence.distinctTargets} targets`);
  }
  if(Array.isArray(evidence.driftFields) && evidence.driftFields.length > 0) {
    const fields = evidence.driftFields.filter((f): f is string => typeof f === 'string');
    if(fields.length > 0) {
      pills.push(`drift: ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? '…' : ''}`);
    }
  }
  if(evidence.unprotectedWriteInGraph === true) {
    pills.push('unprotected write');
  }
  return pills;
}

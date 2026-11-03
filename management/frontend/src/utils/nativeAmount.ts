/** Read-only native amounts: bounded decimal strings, separate from budget input validation. */
const fractionalPlaces = 324;
const unit = 10n ** BigInt(fractionalPlaces);

export function validNativeAmount(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 638 && /^(0|[1-9][0-9]{0,312})(\.[0-9]{1,324})?$/.test(value);
}

/** A shared scale keeps comparison and existing additive checks exact across different native scales. */
export function nativeAmountUnits(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(fractionalPlaces, '0'));
}

export function formatNativeAmountRatio(numerator: bigint, denominator: bigint): string {
  const displayUnit = 100000000n;
  if (numerator > 0n && numerator * displayUnit < denominator) return '<0.00000001';
  const rounded = (numerator * displayUnit * 2n + denominator) / (denominator * 2n);
  const fraction = (rounded % displayUnit).toString().padStart(8, '0').replace(/0+$/, '');
  return (rounded / displayUnit).toString() + (fraction ? '.' + fraction : '');
}

export function formatNativeAmount(value: string | null | undefined): string {
  return validNativeAmount(value) ? formatNativeAmountRatio(nativeAmountUnits(value), unit) : '未知';
}

export function formatNativeMeanAmount(value: string, calls: bigint): string {
  return formatNativeAmountRatio(nativeAmountUnits(value), unit * calls);
}

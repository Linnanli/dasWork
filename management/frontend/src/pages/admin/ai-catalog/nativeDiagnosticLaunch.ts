/** No host, credentials or model configuration may travel through the OS URL. */
export function nativeDiagnosticLaunchUrl(operationId: string): string | undefined {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(operationId)
    ? `daswork://model-diagnostics/${operationId}`
    : undefined;
}

/** Compare bounded decimal CNY inputs as integer cents, without floating point or FX. */
export function nativeDiagnosticBudgetAllowed(value: string, maximum: string | null): boolean {
  const cents = (input: string | null) => {
    if (input === null || !/^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,2})?$/.test(input)) return null;
    const [whole, fraction = ''] = input.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  };
  const amount = cents(value),
    limit = cents(maximum);
  return amount !== null && amount > 0n && limit !== null && amount <= limit;
}

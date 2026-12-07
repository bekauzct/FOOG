/**
 * JSON serialization policy: bigint -> string, Decimal -> string (via its toJSON).
 * Imported once in main.ts / test app factory.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};
export {};

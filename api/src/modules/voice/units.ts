/** "250 gram" of something sold by the kilo is 0.25. */
const IN_UNITS: Record<string, number> = { 'gram>kg': 0.001, 'kg>gram': 1000, 'dozen>piece': 12 };
export const inUnitOf = (qty: number, said: string | undefined, sold: string | undefined) => Math.round(qty * (IN_UNITS[`${said}>${sold}`] ?? 1) * 1000) / 1000;

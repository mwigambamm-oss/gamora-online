/** @param {number} basePrice @param {number} quantity */
export function bulkUnitPrice(basePrice, quantity) {
  const factor = quantity >= 100 ? 0.9 : quantity >= 50 ? 0.95 : quantity >= 10 ? 0.98 : 1;
  return factor === 1 ? basePrice : Math.round(basePrice * factor);
}

/** @param {number} latitude @param {number} longitude */
export function darEsSalaamDistanceKm(latitude, longitude) {
  const radians = (value) => (value * Math.PI) / 180;
  const storeLatitude = -6.82669;
  const storeLongitude = 39.27426;
  const latDelta = radians(latitude - storeLatitude);
  const lonDelta = radians(longitude - storeLongitude);
  const haversine = Math.sin(latDelta / 2) ** 2 + Math.cos(radians(storeLatitude)) * Math.cos(radians(latitude)) * Math.sin(lonDelta / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)) * 10) / 10;
}

/** @param {string} value */
export function normalizeTanzaniaPhone(value) {
  const digits = String(value).replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) return `+255${digits.slice(1)}`;
  if (/^255\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

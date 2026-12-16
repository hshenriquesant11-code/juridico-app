export function normalizeNpu(input: string) {
  const s = input.trim();
  if (!/^(?:\d{20}|\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})$/.test(s)) return "";
  const n = s.replace(/[.-]/g, "");
  return 98n - (BigInt(n.slice(0, 7) + n.slice(9) + "00") % 97n) ===
    BigInt(n.slice(7, 9))
    ? n
    : "";
}
export function formatNpu(number: string) {
  return number.replace(
    /^(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})$/,
    "$1-$2.$3.$4.$5.$6",
  );
}

export function phoneBR(input: string) {
  if (!/^[0-9()+.\s-]+$/.test(input)) return "";
  let n = input.replace(/\D/g, "");
  if (n.length === 13 && n.startsWith("55")) n = n.slice(2);
  return /^[1-9]\d9\d{8}$/.test(n) ? "+55" + n : "";
}

export const man = (won: number) => Math.round(won / 10_000);

/** 7,365만원 / 1억 5,066만원 / -2,942만원 */
export function money(won: number): string {
  const value = man(won);
  const abs = Math.abs(value);
  const eok = Math.floor(abs / 10_000);
  const rest = abs % 10_000;
  const text = eok === 0 ? `${rest.toLocaleString("ko-KR")}만원` : `${eok}억${rest ? ` ${rest.toLocaleString("ko-KR")}만` : ""}원`;
  return value < 0 ? `-${text}` : text;
}

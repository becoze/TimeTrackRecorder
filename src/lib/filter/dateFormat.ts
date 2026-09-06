/** Display `DD/MM/YYYY`; store ISO `YYYY-MM-DD`. */

export function isoToDmy(iso: string | null): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function parseDayInput(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (dmy) {
    const d = dmy[1].padStart(2, "0");
    const mo = dmy[2].padStart(2, "0");
    return `${dmy[3]}-${mo}-${d}`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return iso ? t : null;
}

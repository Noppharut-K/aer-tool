// Compare actual populated addresses, including missing sheets and formula cells with no cached result.
export function compareBooks(current, reference) {
  const differences = [];
  let checked = 0, mismatches = 0;
  const names = new Set([...current.SheetNames,...reference.SheetNames]);
  for (const name of names) {
    const before = checked;
    const a=current.Sheets[name] || {}, b=reference.Sheets[name] || {};
    const cells = new Set([...Object.keys(a),...Object.keys(b)]);
    for (const cell of cells) {
      if (cell.startsWith('!')) continue;
      const read = c => c?.t==='e' ? '#ERROR' : c?.f && c.v==null ? '#NO_CACHE' : String(c?.v??'').trim();
      const x=read(a[cell]), y=read(b[cell]);
      if (!x && !y) continue;
      checked++;
      // Keep station codes with leading zeros distinct from numeric labels.
      const numeric = s => /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(s);
      const invalid = c => c?.t==='e' || (c?.f && c.v==null);
      if (!invalid(a[cell]) && !invalid(b[cell]) &&
          (x===y || (numeric(x) && numeric(y) && Number.isFinite(Number(x)) && Number(x)===Number(y)))) continue;
      mismatches++;
      if (differences.length<50) differences.push([name,cell,x,y]);
    }
    if (before===checked && current.SheetNames.includes(name)!==reference.SheetNames.includes(name)) {
      mismatches++;
      if (differences.length<50) differences.push([name,'—',current.SheetNames.includes(name)?name:'',reference.SheetNames.includes(name)?name:'']);
    }
  }
  return {checked,mismatches,differences};
}

"""Run from aer-tool with python3 scripts/check-samples.py (openpyxl and Node).
Recompute reference statistics from the source workbooks independently of AER.
"""
from pathlib import Path
import json, math, statistics, subprocess
from collections import defaultdict
from openpyxl import load_workbook

root = Path(__file__).resolve().parents[1]
for tab, filename in [('sea', 'DataTest_Seawater.xlsx'), ('sed', 'DataTest_Sediment .xlsx')]:
    book = load_workbook(root.parent / filename, read_only=True, data_only=True)
    rows = book.worksheets[0].values
    columns = next(rows)
    source = [dict(zip(columns, row)) for row in rows]
    book.close()
    groups = defaultdict(list)
    bdl = blanks = 0
    for record in source:
        v = record['Value']
        if v is None or str(v).strip()=='':
            blanks += 1
        elif str(v).strip().startswith('<') or str(v).strip().upper() in ('ND','N.D.','BDL'):
            bdl += 1
        else:
            groups[(record['Parameter'].strip(),(record['Unit'] or '').strip())].append(float(v))
    js = """
      import fs from 'node:fs';
      import {setRaw,setColMap,getState} from './src/core/state.js';
      import {runCore} from './src/core/runCore.js';
      import {calcStat} from './src/core/analysis.js';
      const t=process.argv[1];
      setRaw(t,JSON.parse(fs.readFileSync(0,'utf8')));
      setColMap(t,{layout:'long',fields:{paramName:'Parameter',value:'Value',unit:'Unit',mrl:'MRL',st:'Station',year:'Year',loc:'Location'}});
      const rows=runCore(t);
      const groups=Object.groupBy(rows,r=>JSON.stringify([r.pk,r.unit]));
      console.log(JSON.stringify({bdl:getState(t).bdlSkipped.length,
        groups:Object.entries(groups).map(([key,list])=>[JSON.parse(key),calcStat(list.map(r=>r.val))])}));
    """
    actual = json.loads(subprocess.check_output(['node','--input-type=module','-e',js,tab],input=json.dumps(source),cwd=root,text=True))
    assert bdl == actual['bdl']
    assert {tuple(key) for key, _ in actual['groups']} == set(groups)
    for key, output in actual['groups']:
        values = groups[tuple(key)]
        expected = dict(n=len(values),min=min(values),max=max(values),mean=statistics.mean(values),
                        med=statistics.median(values),sd=statistics.pstdev(values))
        for field, value in expected.items():
            assert math.isclose(value,output[field],rel_tol=1e-10,abs_tol=1e-10), (key,field,value,output[field])
    print(filename,len(source),'rows;',len(groups)*6,'statistics matched;',bdl,'excluded;',blanks,'blank')

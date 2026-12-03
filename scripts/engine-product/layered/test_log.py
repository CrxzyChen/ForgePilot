"""Read libtest identities even when native stderr interrupts a status line."""
import re

def parse(text):
 targets=list(re.finditer(r'^\s*Running (.+)$',text,re.M))
 cases=[]
 for match in re.finditer(r'^test ([^\r\n]+?) \.\.\. (.*?)(?=^test [^\r\n]+? \.\.\. |^failures:|^test result:|\Z)',text,re.M|re.S):
  lines=[line.strip() for line in match[2].splitlines() if line.strip()]
  assert lines and (lines[-1] in ('ok','FAILED') or lines[-1].startswith('ignored')), match[1]
  previous=[target for target in targets if target.start()<match.start()]
  assert previous, 'Unidentified Cargo test target: '+match[1]
  cases.append({'name':match[1],'status':lines[-1],'target':previous[-1][1]})
 summaries=[dict(zip(['passed','failed','ignored','measured','filtered'],map(int,m))) for m in re.findall(r'test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out',text)]
 assert len(cases)==sum(s['passed']+s['failed']+s['ignored'] for s in summaries), 'Identity count differs from libtest summaries'
 return cases,summaries

from pathlib import Path
import subprocess,json
root=Path('/Users/nallylin/Documents/code/dasCowork');o=root/'management/testing/results/litellm-mig09-scoped-history-20261102-evidence'
def run(args):return subprocess.check_output(['docker',*args],text=True)
def states(text):
 rows=[json.loads(line) for line in text.splitlines() if line]
 return {r['ID']:{k:r[k] for k in ['Names','Image','State']} for r in rows}
before=states((o/'docker-before.jsonl').read_text());raw=run(['ps','-a','--format','{{json .}}']);(o/'docker-after-final.jsonl').write_text(raw);after=states(raw)
labels=['adca1102','e3091102','aeca1102','afca1102','b0ca1102','b1ca1102'];remaining={}
for label in labels:
 remaining[label]={}
 for kind,args,fmt in [('containers',['ps','-a'],'{{.ID}}'),('networks',['network','ls'],'{{.ID}}'),('volumes',['volume','ls'],'{{.Name}}')]:remaining[label][kind]=run([*args,'--filter','label=com.daswork.test-run='+label,'--format',fmt]).splitlines()
v={'beforeCount':len(before),'afterCount':len(after),'beforeRunning':sum(r['State']=='running' for r in before.values()),'afterRunning':sum(r['State']=='running' for r in after.values()),'identityImageAndStateUnchanged':before==after,'ownedResourcesRemaining':remaining,'allOwnedResourcesClean':not any(items for groups in remaining.values() for items in groups.values())}
(o/'docker-preservation-check-final.json').write_text(json.dumps(v,indent=2)+'\n');assert v['identityImageAndStateUnchanged'] and v['allOwnedResourcesClean'];print(v)

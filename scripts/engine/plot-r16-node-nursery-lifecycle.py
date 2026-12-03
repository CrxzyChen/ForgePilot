"""Plot all closed-boundary samples; do not hide warmup or add a pass band."""
import json,os,sys
from pathlib import Path
BASE=Path(sys.argv[1]).resolve();os.environ['MPLCONFIGDIR']=str(BASE/'mpl-cache')
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
data=json.loads((BASE/'analysis.json').read_text(encoding='utf8'))
assert data['status']=='PASS_COLLECTION_AND_RECOMPUTATION_ONLY'
fig,axes=plt.subplots(2,1,figsize=(11,6),sharex=True,layout='constrained')
for parent,color,label in [(data['parents'][1],'#426caa','Current default'),(data['parents'][2],'#ab6138','Private Node nursery flag')]:
    rows=parent['rows'];x=[r['cycle']+1 for r in rows]
    for ax,key in zip(axes,['browserRss','mainNewSpaceSize']):ax.plot(x,[r[key]/1048576 for r in rows],color=color,label=label,marker='.',linewidth=1.5)
for ax in axes:
    ax.axvspan(.5,9.5,color='#7e8794',alpha=.12,label='9 fixed warm cycles')
    ax.set_xlim(.5,39.5);ax.grid(alpha=.22)
axes[0].set_ylabel('Browser RSS, MiB\n(main + Node Workers)');axes[0].legend(loc='best',fontsize=9)
axes[1].set_ylabel('Main V8 new_space size, MiB');axes[1].set_xlabel('Completed reopen cycle (all 39 retained)')
fig.suptitle('Natural Workbench boundary memory: one independent pair',fontsize=13)
fig.text(.5,-.025,'Private flag changes main and Node Workers. Boundary samples; leak and R16 qualification unresolved.',ha='center',fontsize=9)
fig.savefig(BASE/'natural-node-nursery.png',dpi=150,bbox_inches='tight')
print(json.dumps(dict(path=str(BASE/'natural-node-nursery.png'),cyclesPerArm=39,qualification='NOT_RUN')))

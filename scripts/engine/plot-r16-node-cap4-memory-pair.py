"""Plot separate residency counters; a single diagnostic pair has no error bars."""
import hashlib,json,sys
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

audit=read(BASE/'audit-result.json');analysis=read(BASE/'analysis.json')
assert audit['status']=='PASS_INDEPENDENT_FIXED_PAIR_DIAGNOSTIC_ONLY'
assert audit['hashes'][str(BASE/'analysis.json')]==sha(BASE/'analysis.json')
assert audit['comparisons']==analysis['comparisons']
output=BASE/'memory-pair.png';assert not output.exists(),'ONE_SHOT_ALREADY_PLOTTED'
plt.rcParams.update({'font.family':'DejaVu Sans','font.size':10,'axes.spines.top':False,'axes.spines.right':False})
figure,axes=plt.subplots(2,2,figsize=(12.8,8.8),layout=None)
titles=[('treeRss','Whole owned process tree'),('mainRss','Main process'),('rendererRss','Renderer process'),('gpuProcessRss','GPU process (host RSS)')]
colors=['#516D95','#DC9A3A'];values=[]
for ax,(key,title)in zip(axes.flat,titles,strict=True):
    for j,mode in enumerate(['default','cap4']):
        heights=[c['growthMiB'][key][mode]for c in analysis['comparisons']]
        xs=[i+(j-.5)*.36 for i in range(3)]
        bars=ax.bar(xs,heights,.34,label=mode,color=colors[j],zorder=3)
        for bar,v in zip(bars,heights):
            ax.annotate(f'{v:.2f}',(bar.get_x()+bar.get_width()/2,v),xytext=(0,4 if v>=0 else -4),textcoords='offset points',ha='center',va='bottom'if v>=0 else'top',fontsize=9)
        values.append(dict(counter=key,mode=mode,growthMiB=heights))
    ax.axhline(0,color='#8090A0',linewidth=.7);ax.grid(axis='y',color='#DEE4EB',linewidth=.6,zorder=0)
    ax.set_xticks(range(3),['1x','1.5x','2x']);ax.set_xlabel('Final in-app DPI');ax.set_ylabel('Last minus first median (MiB)');ax.set_title(title,loc='left',fontweight='bold');ax.margins(y=.2)
axes[0,0].legend(frameon=False,ncol=2,loc='upper left')
figure.suptitle('Resident memory growth: default / cap4',x=.075,ha='left',y=.97,fontsize=19,fontweight='bold')
figure.text(.075,.924,'One chronological pair. Functional work passed; memory qualification NOT_RUN.',fontsize=11,color='#465568')
figure.subplots_adjust(left=.075,right=.97,bottom=.14,top=.86,hspace=.42,wspace=.26)
figure.text(.075,.075,'Each arm: 9 warm + 30 measured cycles. First/last three medians per final DPI. Default ran first.',fontsize=10,color='#465568')
figure.text(.075,.047,'Counters are separate. RSS may include shared pages. GPU process RSS is host memory, not device VRAM.',fontsize=10,color='#465568')
figure.savefig(output,dpi=160);plt.close(figure)
receipt=dict(status='PLOTTED_AUDITED_SINGLE_PAIR_ONLY',analysis=str(BASE/'analysis.json'),analysisSha256=sha(BASE/'analysis.json'),
    audit=str(BASE/'audit-result.json'),auditSha256=sha(BASE/'audit-result.json'),plot=str(output),plotSha256=sha(output),
    script=str(Path(__file__).resolve()),scriptSha256=sha(__file__),values=values,errorBars='NOT_APPLICABLE_SINGLE_PAIR',qualification='NOT_RUN',formalAdmission=False)
with(BASE/'plot-receipt.json').open('x',encoding='utf8')as f:json.dump(receipt,f,indent=2)
print(json.dumps(dict(status=receipt['status'],plot=str(output))))

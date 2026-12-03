"""Isolated real replacement-glyph candidate;does not adopt a runtime font."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
import shutil
import time
import traceback
import urllib.request
import fontTools
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.varLib.builder import buildVarData,buildVarIdxMap
from PIL import Image,ImageDraw,ImageFont

root=Path(__file__).resolve().parents[2]
base=root/'artifacts/engine-functional/r16-font-replacement-candidate'
base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
original_path=root/'third-party/noto-sans-sc/NotoSansSC.ttf'
original_license=root/'third-party/noto-sans-sc/OFL.txt'
rows,downloads=[],[]

def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
protected=[original_path,original_license,root/'studio/contracts/native-ui-resources-v2.ts',root/'studio/resource-validation/native-ui-font-v2.ts']
before={str(p):sha(p) for p in protected}
assert before[str(original_path)]=='a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'
parser=argparse.ArgumentParser()
parser.add_argument('--reuse-donor',type=Path)
args=parser.parse_args()

def fetch(name,url):
    path=out/name
    row={'url':url,'path':str(path),'startedUnixNs':str(time.time_ns()),'status':None,'error':None}
    downloads.append(row)
    try:
        request=urllib.request.Request(url,headers={'User-Agent':'R16-font-candidate-readonly/1'})
        with urllib.request.urlopen(request,timeout=30) as response:
            row['status']=response.status
            row['finalUrl']=response.url
            row['headers']=dict(response.headers)
            with path.open('xb') as stream:
                size=0
                for block in iter(lambda:response.read(1024*1024),b''):
                    size+=len(block)
                    assert size<=16*1024*1024,'UNEXPECTED_DONOR_DOWNLOAD_SIZE'
                    stream.write(block)
        row['bytes']=path.stat().st_size
        row['sha256']=sha(path)
        return path
    except Exception as error:
        row['error']=str(error)
        raise
    finally:
        row['endedUnixNs']=str(time.time_ns())
        (out/'downloads.json').write_text(json.dumps(downloads,indent=2),encoding='utf8')

status='FAIL'
try:
    if args.reuse_donor:
        receipt_path=args.reuse_donor.resolve()
        assert receipt_path.is_relative_to(base)
        prior=json.loads(receipt_path.read_text(encoding='utf8'))
        assert prior['identity']=='r16-font-replacement-candidate/1'
        for name in ['NotoSans-donor.ttf','donor-OFL.txt']:
            row=next(row for row in prior['downloads'] if Path(row['path']).name==name)
            assert row['status']==200 and row['error'] is None
            assert sha(row['path'])==row['sha256']==prior['artifactHashes'][row['path']]
            shutil.copyfile(row['path'],out/name)
            downloads.append({**row,'path':str(out/name),'reusedFrom':row['path'],'sourceReceipt':str(receipt_path),'newNetworkRequest':False})
        donor_path,donor_license=out/'NotoSans-donor.ttf',out/'donor-OFL.txt'
        (out/'downloads.json').write_text(json.dumps(downloads,indent=2),encoding='utf8')
    else:
        donor_path=fetch('NotoSans-donor.ttf','https://raw.githubusercontent.com/google/fonts/main/ofl/notosans/NotoSans%5Bwdth%2Cwght%5D.ttf')
        donor_license=fetch('donor-OFL.txt','https://raw.githubusercontent.com/google/fonts/main/ofl/notosans/OFL.txt')
    assert 'SIL OPEN FONT LICENSE Version 1.1' in donor_license.read_text(encoding='utf8')
    original=TTFont(original_path,recalcTimestamp=False,recalcBBoxes=False)
    donor=TTFont(donor_path,recalcTimestamp=False)
    assert 0xfffd not in original.getBestCmap()
    donor_name=donor.getBestCmap()[0xfffd]
    glyph_set=donor.getGlyphSet(location={'wght':400,'wdth':100})
    recording=DecomposingRecordingPen(glyph_set)
    glyph_set[donor_name].draw(recording)
    assert any(op in ['lineTo','qCurveTo','curveTo'] for op,_ in recording.value),'DONOR_EMPTY_REPLACEMENT'
    scale=original['head'].unitsPerEm/donor['head'].unitsPerEm
    pen=TTGlyphPen(None)
    recording.replay(TransformPen(pen,(scale,0,0,scale,0,0)))
    replacement=pen.glyph()
    assert replacement.numberOfContours>0,'NOT_A_REAL_REPLACEMENT_OUTLINE'
    rows.append({'id':'donor-license-and-real-replacement-outline','status':'PASS',
                 'detail':{'donorGlyph':donor_name,'contours':replacement.numberOfContours,'scale':scale,
                           'version':donor['name'].getDebugName(5),'license':str(donor_license)}})
    candidate=TTFont(original_path,recalcTimestamp=False,recalcBBoxes=False)
    # Decode glyph-indexed variation tables against the original glyph order.
    variations=candidate['gvar'].variations
    hvar=candidate['HVAR'].table
    new_name='r16_replacement_candidate'
    order=candidate.getGlyphOrder()
    assert new_name not in order
    candidate.setGlyphOrder([*order,new_name])
    candidate['glyf'][new_name]=replacement
    replacement.recalcBounds(candidate['glyf'])
    candidate['hmtx'].metrics[new_name]=(round(glyph_set[donor_name].width*scale),replacement.xMin)
    candidate['vmtx'].metrics[new_name]=(candidate['head'].unitsPerEm,candidate['vhea'].ascent-replacement.yMax)
    variations[new_name]=[]
    if hvar.AdvWidthMap is None:
        # A missing advance map uses the original glyph ID as variation index.
        hvar.AdvWidthMap=buildVarIdxMap(range(len(order)),order)
    zero_index=len(hvar.VarStore.VarData)<<16
    hvar.VarStore.VarData.append(buildVarData([], [[]], optimize=False))
    hvar.VarStore.VarDataCount=len(hvar.VarStore.VarData)
    for label in ['AdvWidthMap','LsbMap','RsbMap']:
        mapping=getattr(hvar,label)
        if mapping is not None:mapping.mapping[new_name]=zero_index
    for table in candidate['cmap'].tables:
        if table.isUnicode() and table.format in [4,12]:table.cmap[0xfffd]=new_name
    family='AI Game Sans SC Candidate'
    values={0:original['name'].getDebugName(0)+'\n'+donor['name'].getDebugName(0),
            1:family,3:'AI-Game-Sans-SC-Candidate-1.000',4:family,
            5:'Version 1.000; isolated R16 candidate',6:'AIGameSansSCCandidate',16:family,25:'AIGameSansSCCandidate'}
    for record in candidate['name'].names:
        if record.nameID in values:record.string=values[record.nameID].encode(record.getEncoding())
    if 'DSIG' in candidate:del candidate['DSIG']
    candidate_path=out/'AIGameSansSC-Candidate.ttf'
    candidate.save(candidate_path,reorderTables=False)
    checked=TTFont(candidate_path,recalcTimestamp=False,recalcBBoxes=False)
    old_cmap,new_cmap=original.getBestCmap(),checked.getBestCmap()
    assert set(new_cmap)==set(old_cmap)|{0xfffd}
    for scalar,name in old_cmap.items():
        assert original.getGlyphID(name)==checked.getGlyphID(new_cmap[scalar]),f'CHANGED_CMAP:{scalar}'
    for index,name in enumerate(order):
        checked_name=checked.getGlyphName(index)
        assert original['glyf'][name].compile(original['glyf'])==checked['glyf'][checked_name].compile(checked['glyf']),f'CHANGED_OUTLINE:{name}'
        assert original['hmtx'].metrics[name]==checked['hmtx'].metrics[checked_name],f'CHANGED_METRIC:{name}'
        assert original['vmtx'].metrics[name]==checked['vmtx'].metrics[checked_name]
    assert original.getTableData('fvar')==checked.getTableData('fvar')
    rows.append({'id':'original-font-mappings-outlines-and-metrics-preserved','status':'PASS',
                 'detail':{'originalMappedScalars':len(old_cmap),'originalGlyphs':len(order),'newScalars':[0xfffd],
                           'glyphIdsAndCompiledContoursAndHorizontalVerticalMetrics':'EXACT','variableAxes':'EXACT'}})
    text='中文菜单 当前 Tick 120 国\ufffd'
    image=Image.new('RGB',(1000,320),(22,24,28))
    draw=ImageDraw.Draw(image)
    for row,scale_factor in enumerate([1,1.5,2]):
        size=round(24*scale_factor)
        font=ImageFont.truetype(str(candidate_path),size)
        font.set_variation_by_axes([400])
        draw.text((20,10+row*100),text,font=font,fill=(232,234,239))
        mask=font.getmask('\ufffd')
        assert mask.getbbox() is not None
        prior=ImageFont.truetype(str(original_path),size)
        prior.set_variation_by_axes([400])
        for sample in ['中文菜单 当前 Tick 120 国','AI Game UI 123']:
            assert bytes(font.getmask(sample))==bytes(prior.getmask(sample)),f'CHANGED_REGULAR_RASTER:{sample}'
    image.save(out/'replacement-preview.png')
    rows.append({'id':'candidate-replacement-raster-and-coverage','status':'PASS',
                 'detail':{'replacementGlyph':checked.getGlyphID(new_cmap[0xfffd]),'contours':replacement.numberOfContours,
                           'frequentChineseLatinRasterAt400':'EXACT','rasterScales':[1,1.5,2],'physicalDpiQualification':'NOT_RUN'}})
    for path,expected in before.items():assert sha(path)==expected,path
    (out/'original-OFL.txt').write_bytes(original_license.read_bytes())
    (out/'FONT-PROVENANCE.txt').write_text('Isolated candidate only. Original CJK glyphs preserved; genuine replacement contour from the hashed donor.\nBoth original and donor copyright notices and OFL licenses are retained.\nMain-branch downloads are fixed by their actual recorded SHA256,not a guessed commit.\nCandidate requires owner font-policy decision and both installed backend tests before adoption.\n',encoding='utf8')
    rows.append({'id':'original-runtime-and-frozen-font-unchanged','status':'PASS','detail':{'protectedFiles':before,'adopted':False}})
    status='CANDIDATE_PREPARED_NOT_ADOPTED'
except Exception as error:
    rows.append({'id':'candidate-construction','status':'FAIL','error':str(error),'traceback':traceback.format_exc()})
hashes={**before,str(Path(__file__).resolve()):sha(Path(__file__)),str(root/'docs/testing/R16-FONT-REPLACEMENT-CANDIDATE.json'):sha(root/'docs/testing/R16-FONT-REPLACEMENT-CANDIDATE.json')}
result={'identity':'r16-font-replacement-candidate/1','status':status,'cases':rows,
        'passed':sum(r['status']=='PASS' for r in rows),'failed':sum(r['status']=='FAIL' for r in rows),
        'qualification':'NOT_RUN','fontTools':fontTools.__version__,'downloads':downloads,'hashes':hashes,
        'artifactHashes':{str(p):sha(p) for p in out.iterdir() if p.is_file()},
        'scope':'Isolated derived-font candidate and FreeType raster only. Frozen font/resource/runtime unchanged;owner choice and installed two-backend acceptance remain pending.'}
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps({'status':status,'passed':result['passed'],'failed':result['failed'],'result':str(out/'result.json')}))
raise SystemExit(result['failed']!=0)

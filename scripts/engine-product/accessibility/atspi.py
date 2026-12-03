"""Read/operate only the harness-owned process through its real AT-SPI adapter."""
import sys,json,time
import gi
gi.require_version('Atspi','2.0')
from gi.repository import Atspi
pid=int(sys.argv[1]);operation=sys.argv[2] if len(sys.argv)>2 else 'tree';label=sys.argv[3] if len(sys.argv)>3 else ''
assert pid>1 and operation in ('tree','focus','invoke','text-contract')
end=time.monotonic()+15
while True:
 desktop=Atspi.get_desktop(0)
 roots=[desktop.get_child_at_index(i) for i in range(desktop.get_child_count())]
 roots=[r for r in roots if r.get_process_id()==pid]
 if roots:break
 assert time.monotonic()<end,'OWNED_ATSPI_PROCESS_NOT_FOUND'
 time.sleep(.1)
rows=[];targets=[]
def walk(node,depth=0):
 assert depth<=64 and len(rows)<4096
 name=node.get_name();role=node.get_role_name();text=''
 interface=node.get_text_iface()
 if interface:
  count=interface.get_character_count();assert count<=4096
  text=Atspi.Text.get_text(interface,0,count)
 rows.append({'depth':depth,'name':name,'role':role,'text':text})
 if name==label:targets.append(node)
 for i in range(node.get_child_count()):walk(node.get_child_at_index(i),depth+1)
for r in roots:walk(r)
contract=None
if operation!='tree':
 assert len(targets)==1,('ACTION_TARGET',label,len(targets))
 node=targets[0]
 if operation=='text-contract':
  states=node.get_state_set();text=node.get_text_iface();assert text
  assert not states.contains(Atspi.StateType.EDITABLE)
  assert states.contains(Atspi.StateType.READ_ONLY)
  before=Atspi.Text.get_text(text,0,text.get_character_count())
  editable=node.get_editable_text_iface()
  write=False if editable is None else editable.set_text_contents('CA01 must not replace text')
  assert write is False
  assert text.get_n_selections()==0
  caret=text.set_caret_offset(1);selection=text.set_selection(0,0,1)
  added=text.add_selection(0,1);removed=text.remove_selection(0)
  assert all(v is False for v in [caret,selection,added,removed])
  after=Atspi.Text.get_text(text,0,text.get_character_count());assert before==after
  contract={'readOnly':True,'editable':False,'before':before,'after':after,'setValue':write,'setCaret':caret,'setSelection':selection,'addSelection':added,'removeSelection':removed,'method':'Real AT-SPI metadata and synchronous operation return values'}
 elif operation=='focus':assert node.get_component_iface().grab_focus()
 else:
  interface=node.get_action_iface();assert interface
  actions=[interface.get_action_name(i) for i in range(interface.get_n_actions())]
  index=next(i for i,n in enumerate(actions) if n in ('click','press'))
  assert interface.do_action(index)
print(json.dumps({'status':'PASS','tree':json.dumps(rows,ensure_ascii=False),'operation':operation,'label':label,'method':'Real AT-SPI owned process query/action','textContract':contract},ensure_ascii=False))

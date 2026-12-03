"""Detached, bounded owned-process observations; not numerical peak qualification."""
import json
import sys
import time
import psutil


def identity(process):
    return dict(pid=process.pid, birth=process.create_time(), name=process.name())


if sys.argv[1] == 'snapshot':
    root = psutil.Process(int(sys.argv[2]))
    before = time.time_ns()
    root_id = identity(root)
    rows = []
    for process in [root, *root.children(recursive=True)]:
        try:
            row = identity(process)
            with process.oneshot():
                memory = process.memory_info()
                row.update(status='MEASURED', rss=memory.rss, private=memory.private,
                           cpuSeconds=sum(process.cpu_times()[:2]))
            assert identity(process)['birth'] == row['birth']
        except psutil.NoSuchProcess:
            row = dict(pid=process.pid, status='EXITED_DURING_READ')
        rows.append(row)
    assert identity(root) == root_id
    print(json.dumps(dict(root=root_id, beforeNs=before, afterNs=time.time_ns(),
                          processes=rows, psutil=psutil.__version__,
                          scope='Sequential owned process counters, no causal subtraction or complete short-lived-process/peak guarantee.')))
elif sys.argv[1] == 'retirement':
    rows = json.loads(open(sys.argv[2], encoding='utf8').read())
    alive = []
    for row in rows:
        try:
            process = psutil.Process(row['pid'])
            if process.create_time() == row['birth'] and process.is_running():
                alive.append(row)
        except psutil.NoSuchProcess:
            pass
    print(json.dumps(dict(checked=len(rows), alive=alive)))
else:
    raise SystemExit('Unknown observation operation')

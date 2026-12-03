"""Read existing ETL header loss counters;no playback or recorder operation."""
import argparse
import ctypes
from ctypes import wintypes as w
import hashlib
import json
import os
from pathlib import Path
import sys
import time

class SystemTime(ctypes.Structure):
    _fields_ = [(name,w.WORD) for name in ['year','month','dayOfWeek','day','hour','minute','second','milliseconds']]

class TimeZone(ctypes.Structure):
    _fields_ = [('bias',w.LONG),('standardName',w.WCHAR*32),('standardDate',SystemTime),('standardBias',w.LONG),
                ('daylightName',w.WCHAR*32),('daylightDate',SystemTime),('daylightBias',w.LONG)]

class Header(ctypes.Structure):
    _fields_ = [('bufferSize',w.ULONG),('version',w.ULONG),('providerVersion',w.ULONG),('processors',w.ULONG),
                ('endTime',ctypes.c_longlong),('timerResolution',w.ULONG),('maximumFileSize',w.ULONG),
                ('logFileMode',w.ULONG),('buffersWritten',w.ULONG),('startBuffers',w.ULONG),
                ('pointerSize',w.ULONG),('eventsLost',w.ULONG),('cpuSpeedMHz',w.ULONG),
                ('loggerName',ctypes.c_void_p),('logFileName',ctypes.c_void_p),('timeZone',TimeZone),
                ('bootTime',ctypes.c_longlong),('perfFreq',ctypes.c_longlong),('startTime',ctypes.c_longlong),
                ('reservedFlags',w.ULONG),('buffersLost',w.ULONG)]

class Options(ctypes.Structure):
    _fields_ = [('modes',w.ULONG),('eventCallback',ctypes.c_void_p),('eventContext',ctypes.c_void_p),
                ('bufferCallback',ctypes.c_void_p),('bufferContext',ctypes.c_void_p)]

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('trace',type=Path)
args = parser.parse_args()
trace = args.trace.resolve()
result = {'identity':'r16-etl-header-loss/1','status':'NOT_RUN','trace':str(trace),
          'beforeUnixNs':str(time.time_ns()),'error':None,'header':None,
          'scope':'Installed OpenTraceFromFile header only. No ProcessTrace,live logger or WPR operation.'}
handle = None
callback_invocations = 0

def buffer_callback_body(*args):
    global callback_invocations
    callback_invocations += 1
    return True

def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):
            digest.update(block)
    return digest.hexdigest()

try:
    assert trace.is_relative_to(root/'artifacts') and trace.suffix=='.etl','ARTIFACT_ETL_REQUIRED'
    assert ctypes.sizeof(ctypes.c_void_p)==8 and ctypes.sizeof(Header)==280 and ctypes.sizeof(Options)==40,'UNSUPPORTED_HOST_ABI'
    assert Header.endTime.offset==16 and Header.timeZone.offset==72 and Header.buffersLost.offset==276,'HEADER_ABI_MISMATCH'
    api = ctypes.WinDLL('sechost',use_last_error=True)
    api.OpenTraceFromFile.argtypes = [w.LPCWSTR,ctypes.POINTER(Options),ctypes.POINTER(Header)]
    api.OpenTraceFromFile.restype = ctypes.c_ulonglong
    api.CloseTrace.argtypes = [ctypes.c_ulonglong]
    api.CloseTrace.restype = w.ULONG
    options,header = Options(),Header()
    buffer_callback = ctypes.WINFUNCTYPE(w.BOOL,ctypes.c_void_p,w.ULONG,ctypes.c_void_p,ctypes.c_void_p)(buffer_callback_body)
    options.bufferCallback = ctypes.cast(buffer_callback,ctypes.c_void_p)
    handle = api.OpenTraceFromFile(str(trace),ctypes.byref(options),ctypes.byref(header))
    assert handle != 0xffffffffffffffff,f'OPEN_TRACE_FAILED:{ctypes.get_last_error()}'
    assert header.pointerSize==8,'TRACE_POINTER_SIZE_UNSUPPORTED'
    assert header.bufferSize>0 and header.buffersWritten>0 and header.perfFreq>0,'INVALID_TRACE_HEADER'
    assert 0<header.startTime<=header.endTime,'TRACE_NOT_FINALIZED'
    result['header'] = {key:getattr(header,key) for key in ['bufferSize','providerVersion','processors','buffersWritten',
                       'pointerSize','eventsLost','buffersLost','perfFreq','startTime','endTime','reservedFlags']}
    result['header']={k:str(v) if k in ['perfFreq','startTime','endTime'] else v for k,v in result['header'].items()}
    result['status']='HEADER_READ_NOT_QUALIFIED'
except Exception as error:
    result['error']=str(error)
finally:
    if handle is not None and handle!=0xffffffffffffffff:
        closed=api.CloseTrace(handle)
        result['closeTraceStatus']=closed
        if closed!=0:
            result['status']='NOT_RUN'
            result['error']=(result['error'] or '')+f';CLOSE_TRACE_FAILED:{closed}'
result['afterUnixNs']=str(time.time_ns())
result['callbackInvocations']=callback_invocations
paths=[Path(__file__),Path(sys.executable),root/'docs/testing/R16-ETL-HEADER-LOSS.json',
       Path(os.environ['SystemRoot'])/'System32/advapi32.dll',Path(os.environ['SystemRoot'])/'System32/sechost.dll']
sdk = Path('C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0/shared/evntrace.h')
paths.append(sdk)
if trace.is_file():
    paths.append(trace)
result['hashes']={str(p.resolve()):sha(p) for p in paths}
print(json.dumps(result))
raise SystemExit(result['status']!='HEADER_READ_NOT_QUALIFIED')

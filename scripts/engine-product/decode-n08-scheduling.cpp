// Offline, read-only ETL extraction with the installed Windows SDK. No tracing,
// process control, affinity or privilege changes. Raw layout coordinates follow
// Microsoft's TraceEvent KernelTraceEventParser CSwitch/ReadyThread/StackWalk/
// DPC/ISR/ImageLoad definitions; unknown versions/lengths are counted, not guessed.
#define NOMINMAX
#include <windows.h>
#include <evntrace.h>
#include <evntcons.h>
#include <cstdio>
#include <cstring>
#include <map>
#include <string>
#include <cstdint>
static GUID threadGuid,perfGuid,stackGuid,imageGuid,traceGuid;
static unsigned targetPid,targetTid;
static uint64_t events=0,invalid=0,csAll=0,csTarget=0,readyTarget=0;
static uint64_t firstQpc=UINT64_MAX,lastQpc=0;
static std::map<unsigned,unsigned long long> versions;
template<class T> T at(PEVENT_RECORD e,size_t offset){T v{};memcpy(&v,(char*)e->UserData+offset,sizeof v);return v;}
static void quoted(const std::string& s){putchar('"');for(unsigned char c:s){if(c=='"'||c=='\\')putchar('\\');if(c>=32)putchar(c);else printf("\\u%04x",c);}putchar('"');}
static void prefix(const char* type,PEVENT_RECORD e){printf("{\"type\":\"%s\",\"qpc\":%lld,\"cpu\":%u,\"version\":%u,\"opcode\":%u",type,e->EventHeader.TimeStamp.QuadPart,e->BufferContext.ProcessorIndex,e->EventHeader.EventDescriptor.Version,e->EventHeader.EventDescriptor.Opcode);}
static void WINAPI event(PEVENT_RECORD e){
 ++events;auto qpc=static_cast<uint64_t>(e->EventHeader.TimeStamp.QuadPart);if(qpc<firstQpc)firstQpc=qpc;if(qpc>lastQpc)lastQpc=qpc;
 auto& id=e->EventHeader.ProviderId;unsigned op=e->EventHeader.EventDescriptor.Opcode,v=e->EventHeader.EventDescriptor.Version,n=e->UserDataLength;
 if(IsEqualGUID(id,threadGuid)&&op==36){
  ++csAll;++versions[v];if(v<2||n<24){++invalid;return;}
  auto next=at<uint32_t>(e,0),old=at<uint32_t>(e,4);if(next!=targetTid&&old!=targetTid)return;
  ++csTarget;prefix("switch",e);printf(",\"new\":%u,\"old\":%u,\"oldState\":%u,\"waitReason\":%u,\"waitMode\":%u,\"newPriority\":%u,\"oldPriority\":%u}\n",next,old,at<uint8_t>(e,14),at<uint8_t>(e,12),at<uint8_t>(e,13),at<uint8_t>(e,8),at<uint8_t>(e,9));
 }else if(IsEqualGUID(id,threadGuid)&&op==50){
  if(n<8){++invalid;return;}if(at<uint32_t>(e,0)!=targetTid)return;++readyTarget;prefix("ready",e);printf(",\"thread\":%u,\"flag\":%u}\n",targetTid,at<uint8_t>(e,6));
 }else if(IsEqualGUID(id,threadGuid)&&op>=1&&op<=4){
  if(v<2||n<8){++invalid;return;}if(at<uint32_t>(e,4)!=targetTid)return;prefix("thread",e);printf(",\"process\":%u,\"thread\":%u}\n",at<uint32_t>(e,0),targetTid);
 }else if(IsEqualGUID(id,stackGuid)&&op==32){
  if(n<16){++invalid;return;}if(at<uint32_t>(e,12)!=targetTid)return;
  if(at<uint32_t>(e,8)!=targetPid||(n-16)%8){++invalid;return;}
  prefix("stack",e);printf(",\"eventQpc\":%llu,\"process\":%u,\"thread\":%u,\"addresses\":[",at<uint64_t>(e,0),targetPid,targetTid);
  for(unsigned i=16;i<n;i+=8)printf("%s\"0x%llx\"",i==16?"":",",at<uint64_t>(e,i));puts("]}");
 }else if(IsEqualGUID(id,perfGuid)&&op==46){
  if(n<16){++invalid;return;}if(at<uint32_t>(e,8)!=targetTid)return;prefix("sample",e);printf(",\"ip\":\"0x%llx\",\"thread\":%u}\n",at<uint64_t>(e,0),targetTid);
 }else if(IsEqualGUID(id,perfGuid)&&(op==50||op==66||op==67||op==68||op==69)){
  if(n<16){++invalid;return;}prefix("interrupt",e);printf(",\"startQpc\":%llu,\"routine\":\"0x%llx\"}\n",at<uint64_t>(e,0),at<uint64_t>(e,8));
 }else if(IsEqualGUID(id,imageGuid)&&(op==10||op==2||op==3||op==4)){
  if(v<2||n<58){++invalid;return;}unsigned pid=at<uint32_t>(e,16);if(pid!=targetPid&&pid!=0)return;
  auto data=(const wchar_t*)((char*)e->UserData+56);size_t max=(n-56)/2,len=0;while(len<max&&data[len])++len;if(len==max){++invalid;return;}
  int count=WideCharToMultiByte(CP_UTF8,0,data,(int)len,nullptr,0,nullptr,nullptr);std::string name(count,0);WideCharToMultiByte(CP_UTF8,0,data,(int)len,name.data(),count,nullptr,nullptr);
  prefix("image",e);printf(",\"process\":%u,\"base\":\"0x%llx\",\"size\":%llu,\"file\":",pid,at<uint64_t>(e,0),at<uint64_t>(e,8));quoted(name);puts("}");
 }else if(IsEqualGUID(id,traceGuid)&&op==82){
  if(n<8||8ull+8ull*at<uint32_t>(e,0)>n){++invalid;return;}prefix("lastDropped",e);printf(",\"times\":[");for(unsigned i=0;i<at<uint32_t>(e,0);i++)printf("%s%llu",i?",":"",at<uint64_t>(e,8+i*8));puts("]}");
 }
}
int wmain(int argc,wchar_t** argv){
 if(argc!=4)return 2;targetPid=wcstoul(argv[2],nullptr,10);targetTid=wcstoul(argv[3],nullptr,10);if(!targetPid||!targetTid)return 2;
 CLSIDFromString(L"{3d6fa8d1-fe05-11d0-9dda-00c04fd7ba7c}",&threadGuid);CLSIDFromString(L"{ce1dbfb4-137e-4da6-87b0-3f59aa102cbc}",&perfGuid);CLSIDFromString(L"{def2fe46-7bd6-4b80-bd94-f57fe20d0ce3}",&stackGuid);CLSIDFromString(L"{2cb15d1d-5fc1-11d2-abe1-00a0c911f518}",&imageGuid);CLSIDFromString(L"{68fdd900-4a3e-11d1-84f4-0000f80464e3}",&traceGuid);
 EVENT_TRACE_LOGFILEW log{};log.LogFileName=argv[1];log.ProcessTraceMode=PROCESS_TRACE_MODE_EVENT_RECORD|PROCESS_TRACE_MODE_RAW_TIMESTAMP;log.EventRecordCallback=event;
 auto handle=OpenTraceW(&log);if(handle==INVALID_PROCESSTRACE_HANDLE){fprintf(stderr,"OpenTrace:%lu\n",GetLastError());return 3;}
 printf("{\"type\":\"header\",\"frequency\":%lld,\"clockType\":%lu,\"pointerSize\":%lu,\"eventsLost\":%lu,\"buffersLost\":%lu,\"process\":%u,\"thread\":%u}\n",log.LogfileHeader.PerfFreq.QuadPart,log.LogfileHeader.ReservedFlags,log.LogfileHeader.PointerSize,log.LogfileHeader.EventsLost,log.LogfileHeader.BuffersLost,targetPid,targetTid);
 if(log.LogfileHeader.PointerSize!=8||(log.LogfileHeader.ReservedFlags&3)!=1){CloseTrace(handle);return 4;}
 auto result=ProcessTrace(&handle,1,nullptr,nullptr);CloseTrace(handle);
 printf("{\"type\":\"summary\",\"result\":%lu,\"events\":%llu,\"invalidLayouts\":%llu,\"switchEvents\":%llu,\"targetSwitches\":%llu,\"targetReady\":%llu,\"firstQpc\":%llu,\"lastQpc\":%llu,\"logFileMode\":%lu,\"switchVersions\":{",result,events,invalid,csAll,csTarget,readyTarget,firstQpc,lastQpc,log.LogfileHeader.LogFileMode);bool first=true;for(auto [version,count]:versions){printf("%s\"%u\":%llu",first?"":",",version,count);first=false;}puts("}}");
 return result?5:0;
}

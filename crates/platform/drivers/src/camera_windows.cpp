// Bounded Media Foundation camera adapter. No game state, encoder, file or GPU API.
#define NOMINMAX
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <wrl/client.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#include <cstring>
using Microsoft::WRL::ComPtr;
struct Endpoint {char key[1024];char name[256];};
struct Context {
    HRESULT com, mf;
    Context():com(CoInitializeEx(nullptr,COINIT_MULTITHREADED)),mf(FAILED(com)&&com!=RPC_E_CHANGED_MODE?com:MFStartup(MF_VERSION)){}
    ~Context(){if(SUCCEEDED(mf))MFShutdown();if(SUCCEEDED(com))CoUninitialize();}
};
static int code(HRESULT hr){return hr==E_ACCESSDENIED?-2:-9;}
static HRESULT devices(IMFActivate*** list,UINT32* count){ComPtr<IMFAttributes>a;HRESULT hr=MFCreateAttributes(&a,1);if(SUCCEEDED(hr))hr=a->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE,MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID);return FAILED(hr)?hr:MFEnumDeviceSources(a.Get(),list,count);}
static bool text(IMFActivate* a,REFGUID id,char* out,int capacity){WCHAR* s=nullptr;UINT32 n=0;if(FAILED(a->GetAllocatedString(id,&s,&n)))return false;int count=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,s,-1,out,capacity,nullptr,nullptr);CoTaskMemFree(s);return count>0;}
extern "C" int aigame_camera_inventory(Endpoint* out,unsigned capacity){
    if(!out||capacity!=16)return -7;Context c;if(FAILED(c.mf))return code(c.mf);IMFActivate** list=nullptr;UINT32 count=0;auto hr=devices(&list,&count);if(FAILED(hr))return code(hr);int result=count>capacity?-7:(int)count;
    for(UINT32 i=0;i<count;i++){if(i<capacity&&(!text(list[i],MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK,out[i].key,1024)||!text(list[i],MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME,out[i].name,256)))result=-7;list[i]->Release();}CoTaskMemFree(list);return result;
}
struct State {
    std::atomic<bool> stop{false},inflight{false},done{false};std::atomic<int> error{0},retirement_error{0};
    std::mutex mutex;std::condition_variable wake;bool ready=false,has_frame=false;
    unsigned width,height,fps;ULONGLONG deadline;uint64_t sequence=0,timestamp=0;LONG stride=0;
    std::vector<unsigned char> pixels;
    State(unsigned w,unsigned h,unsigned f,unsigned ms):width(w),height(h),fps(f),deadline(GetTickCount64()+ms),pixels(size_t(w)*h*4){}
};
struct Callback final:IMFSourceReaderCallback {
    std::atomic<ULONG> refs{1};std::shared_ptr<State>s;
    explicit Callback(std::shared_ptr<State> state):s(std::move(state)){}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out)override {if(!out)return E_POINTER;*out=nullptr;if(id==__uuidof(IUnknown)||id==__uuidof(IMFSourceReaderCallback)){*out=static_cast<IMFSourceReaderCallback*>(this);AddRef();return S_OK;}return E_NOINTERFACE;}
    ULONG STDMETHODCALLTYPE AddRef()override{return ++refs;}
    ULONG STDMETHODCALLTYPE Release()override{auto n=--refs;if(!n)delete this;return n;}
    HRESULT STDMETHODCALLTYPE OnEvent(DWORD,IMFMediaEvent* event)override{HRESULT hr=S_OK;if(event&&SUCCEEDED(event->GetStatus(&hr))&&FAILED(hr))s->error=-5;return S_OK;}
    HRESULT STDMETHODCALLTYPE OnFlush(DWORD)override{s->inflight=false;s->wake.notify_all();return S_OK;}
    HRESULT STDMETHODCALLTYPE OnReadSample(HRESULT hr,DWORD,DWORD flags,LONGLONG time,IMFSample* sample)override{
        if(s->stop||GetTickCount64()>=s->deadline){s->inflight=false;s->wake.notify_all();return S_OK;}
        if(FAILED(hr)||(flags&(MF_SOURCE_READERF_ERROR|MF_SOURCE_READERF_ENDOFSTREAM|MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED))){s->error=FAILED(hr)?code(hr):-5;}
        else if(sample){
            ComPtr<IMFMediaBuffer> buffer;ComPtr<IMF2DBuffer> two;BYTE* data=nullptr;LONG pitch=s->stride;DWORD length=0;bool locked=false,is2d=false;
            hr=sample->ConvertToContiguousBuffer(&buffer);
            if(SUCCEEDED(hr)&&SUCCEEDED(buffer.As(&two))){hr=two->Lock2D(&data,&pitch);is2d=SUCCEEDED(hr);locked=is2d;}
            else if(SUCCEEDED(hr)){hr=buffer->Lock(&data,nullptr,&length);locked=SUCCEEDED(hr);if(locked&&length<size_t(abs(pitch))*s->height)hr=E_INVALIDARG;else if(locked&&pitch<0)data+=size_t(-pitch)*(s->height-1);}
            if(SUCCEEDED(hr)&&data&&abs(pitch)>=LONG(s->width*4)){
                std::unique_lock<std::mutex> guard(s->mutex,std::try_to_lock);
                if(guard.owns_lock()&&!s->stop&&GetTickCount64()<s->deadline){
                    for(unsigned y=0;y<s->height;y++){const BYTE* src=data+ptrdiff_t(y)*pitch;BYTE* dst=s->pixels.data()+size_t(y)*s->width*4;for(unsigned x=0;x<s->width;x++){dst[4*x]=src[4*x+2];dst[4*x+1]=src[4*x+1];dst[4*x+2]=src[4*x];dst[4*x+3]=255;}}
                    s->sequence++;s->timestamp=time<0?0:uint64_t(time)/10;s->has_frame=true;
                }
            }else s->error=-7;
            if(locked){if(is2d)two->Unlock2D();else buffer->Unlock();}
        }
        s->inflight=false;s->wake.notify_all();return S_OK;
    }
};
struct Owner {std::shared_ptr<State>s;std::thread worker;};
static void run(std::shared_ptr<State>s,std::string key){
    Context context;ComPtr<IMFMediaSource>source;ComPtr<IMFSourceReader>reader;ComPtr<Callback>callback;HRESULT hr=context.mf;int failure=0;
    if(SUCCEEDED(hr)){
        IMFActivate**list=nullptr;UINT32 count=0;hr=devices(&list,&count);bool found=false;
        if(SUCCEEDED(hr)){for(UINT32 i=0;i<count;i++){char id[1024]={};if(text(list[i],MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_SYMBOLIC_LINK,id,1024)&&key==id){found=true;hr=list[i]->ActivateObject(IID_PPV_ARGS(&source));}list[i]->Release();}CoTaskMemFree(list);if(!found){failure=-3;hr=E_FAIL;}}
    }
    if(SUCCEEDED(hr)){
        callback.Attach(new Callback(s));ComPtr<IMFAttributes>attributes;hr=MFCreateAttributes(&attributes,2);
        if(SUCCEEDED(hr))hr=attributes->SetUnknown(MF_SOURCE_READER_ASYNC_CALLBACK,callback.Get());
        if(SUCCEEDED(hr))hr=attributes->SetUINT32(MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING,TRUE);
        if(SUCCEEDED(hr))hr=MFCreateSourceReaderFromMediaSource(source.Get(),attributes.Get(),&reader);
        if(SUCCEEDED(hr))hr=reader->SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS,FALSE);
        if(SUCCEEDED(hr))hr=reader->SetStreamSelection(MF_SOURCE_READER_FIRST_VIDEO_STREAM,TRUE);
        bool matched=false;
        for(DWORD i=0;SUCCEEDED(hr)&&i<512;i++){
            ComPtr<IMFMediaType>type;hr=reader->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM,i,&type);if(FAILED(hr))break;
            UINT32 w=0,h=0,n=0,d=0;MFGetAttributeSize(type.Get(),MF_MT_FRAME_SIZE,&w,&h);MFGetAttributeRatio(type.Get(),MF_MT_FRAME_RATE,&n,&d);
            if(w==s->width&&h==s->height&&d&&n==s->fps*d){hr=reader->SetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM,nullptr,type.Get());matched=SUCCEEDED(hr);break;}
        }
        if(!matched){failure=-4;hr=E_FAIL;}
        if(SUCCEEDED(hr)){
            ComPtr<IMFMediaType>type;hr=MFCreateMediaType(&type);
            if(SUCCEEDED(hr))hr=type->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video);
            if(SUCCEEDED(hr))hr=type->SetGUID(MF_MT_SUBTYPE,MFVideoFormat_RGB32);
            if(SUCCEEDED(hr))hr=reader->SetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM,nullptr,type.Get());
            if(SUCCEEDED(hr))hr=reader->GetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM,&type);
            UINT32 w=0,h=0;if(SUCCEEDED(hr))hr=MFGetAttributeSize(type.Get(),MF_MT_FRAME_SIZE,&w,&h);
            if(SUCCEEDED(hr)&&(w!=s->width||h!=s->height)){failure=-4;hr=E_FAIL;}
            UINT32 stride=0;if(SUCCEEDED(hr)){if(SUCCEEDED(type->GetUINT32(MF_MT_DEFAULT_STRIDE,&stride)))s->stride=LONG(stride);else s->stride=LONG(w*4);}
        }
    }
    {std::lock_guard<std::mutex>guard(s->mutex);if(FAILED(hr))s->error=failure?failure:code(hr);s->ready=true;}s->wake.notify_all();
    while(SUCCEEDED(hr)&&!s->stop&&!s->error&&GetTickCount64()<s->deadline){
        if(!s->inflight.exchange(true)){hr=reader->ReadSample(MF_SOURCE_READER_FIRST_VIDEO_STREAM,0,nullptr,nullptr,nullptr,nullptr);if(FAILED(hr)){s->error=code(hr);break;}}
        std::unique_lock<std::mutex>guard(s->mutex);ULONGLONG now=GetTickCount64();if(now>=s->deadline)break;s->wake.wait_for(guard,std::chrono::milliseconds((std::min)(ULONGLONG(10),s->deadline-now)));
    }
    s->stop=true;if(reader)reader->Flush(MF_SOURCE_READER_FIRST_VIDEO_STREAM);if(source){hr=source->Shutdown();if(FAILED(hr))s->retirement_error=code(hr);}reader.Reset();source.Reset();callback.Reset();
    {std::lock_guard<std::mutex>guard(s->mutex);std::fill(s->pixels.begin(),s->pixels.end(),0);s->has_frame=false;}s->done=true;s->wake.notify_all();
}
extern "C" void* aigame_camera_open(const char* key,unsigned w,unsigned h,unsigned fps,unsigned budget,int* error){
    if(!error)return nullptr;*error=-7;if(!key||!budget||budget>2000||!fps||fps>30||!((w==320&&h==240)||(w==640&&h==480)||(w==1280&&h==720)))return nullptr;
    try{auto owner=std::make_unique<Owner>();owner->s=std::make_shared<State>(w,h,fps,budget);auto s=owner->s;owner->worker=std::thread(run,s,std::string(key));std::unique_lock<std::mutex>guard(s->mutex);bool ready=s->wake.wait_for(guard,std::chrono::seconds(5),[&]{return s->ready;});guard.unlock();
        if(!ready||s->error||s->stop){s->stop=true;s->wake.notify_all();*error=!ready?-8:s->error.load()?s->error.load():-2;
            // The worker retains its shared state if initialization is still blocked.
            if(s->done)owner->worker.join();else owner->worker.detach();return nullptr;}
        *error=0;return owner.release();
    }catch(...){*error=-9;return nullptr;}
}
extern "C" int aigame_camera_poll(void* pointer,unsigned char* output,size_t length,uint64_t* sequence,uint64_t* timestamp){
    if(!pointer||!output||!sequence||!timestamp)return -7;auto s=static_cast<Owner*>(pointer)->s;if(length!=s->pixels.size())return -7;if(s->error)return s->error;if(s->stop)return -2;
    std::unique_lock<std::mutex>guard(s->mutex,std::try_to_lock);if(!guard.owns_lock()||!s->has_frame)return 0;if(s->stop||GetTickCount64()>=s->deadline)return -2;
    memcpy(output,s->pixels.data(),length);*sequence=s->sequence;*timestamp=s->timestamp;s->has_frame=false;return 1;
}
extern "C" int aigame_camera_retire(void* pointer){
    if(!pointer)return 0;auto owner=static_cast<Owner*>(pointer);auto s=owner->s;s->stop=true;s->wake.notify_all();std::unique_lock<std::mutex>guard(s->mutex);bool done=s->wake.wait_for(guard,std::chrono::seconds(5),[&]{return s->done.load();});guard.unlock();if(!done)return -6;
    if(owner->worker.joinable())owner->worker.join();if(s->retirement_error)return s->retirement_error;delete owner;return 0;
}

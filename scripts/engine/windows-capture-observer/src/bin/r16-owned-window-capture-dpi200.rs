//! Read-only capture of one caller-owned window. No engine/runtime dependency.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use windows::{core::{Interface, factory},
    Graphics::{Capture::{Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession}, DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat}},
    Win32::{Foundation::{CloseHandle, FILETIME, HANDLE, HMODULE, HWND, POINT, RECT},
        Graphics::{Direct3D::D3D_DRIVER_TYPE_HARDWARE, Direct3D11::*, Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS}, Dxgi::{IDXGIDevice, Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC}}, Gdi::ClientToScreen},
        System::{Performance::{QueryPerformanceCounter, QueryPerformanceFrequency}, Threading::{OpenProcess, GetProcessTimes, GetProcessId, PROCESS_QUERY_LIMITED_INFORMATION}, WinRT::{RoInitialize, RO_INIT_MULTITHREADED, Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess}, Graphics::Capture::IGraphicsCaptureItemInterop}},
        UI::{HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetDpiForWindow}, WindowsAndMessaging::{GetWindowThreadProcessId, GetClientRect, IsWindowVisible, WindowFromPoint}}}};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
struct Owner { hwnd: HWND, pid: u32, birth: u64, process: HANDLE }
impl Drop for Owner { fn drop(&mut self) { unsafe { let _ = CloseHandle(self.process); } } }
impl Owner {
    fn check(&self) -> Result<()> { unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(self.hwnd, Some(&mut pid));
        if pid != self.pid || GetProcessId(self.process) != self.pid || !IsWindowVisible(self.hwnd).as_bool() { return Err("OWNED_WINDOW_IDENTITY".into()); }
        let (mut birth, mut end, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
        GetProcessTimes(self.process, &mut birth, &mut end, &mut kernel, &mut user)?;
        let number = |f: FILETIME| (u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime);
        if number(birth) != self.birth || number(end) != 0 { return Err("OWNED_PROCESS_BIRTH_OR_EXIT".into()); }
        Ok(())
    } }
    fn geometry(&self) -> Result<(RECT, POINT, u32)> { unsafe {
        self.check()?;
        let mut outer = RECT::default();
        DwmGetWindowAttribute(self.hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &mut outer as *mut _ as _, std::mem::size_of::<RECT>() as u32)?;
        let mut origin = POINT::default();
        if !ClientToScreen(self.hwnd, &mut origin).as_bool() { return Err("CLIENT_ORIGIN".into()); }
        let dpi = GetDpiForWindow(self.hwnd);
        let mut client = RECT::default(); GetClientRect(self.hwnd, &mut client)?;
        if dpi != 192 || client.right != 2560 || client.bottom != 1440 { return Err("EXPECTED_ACTUAL_DPI200_CLIENT2560X1440".into()); }
        for (x,y) in [(80,80),(1359,80),(80,1239),(1359,1239)] {
            let mut cover_pid = 0;
            GetWindowThreadProcessId(WindowFromPoint(POINT{x: origin.x+x, y: origin.y+y}), Some(&mut cover_pid));
            if cover_pid != self.pid { return Err("OWNED_PANEL_OCCLUDED".into()); }
        }
        Ok((outer, origin, dpi))
    } }
}
fn utc() -> Result<String> { Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos().to_string()) }
fn qpc() -> Result<i64> { let mut value=0; unsafe { QueryPerformanceCounter(&mut value)?; } Ok(value) }
fn bridge() -> Result<Value> { let before=utc()?; let q=qpc()?; let after=utc()?; Ok(json!({"unixBeforeNs":before,"qpc":q.to_string(),"unixAfterNs":after})) }

// The API explicitly permits S_OK with a null frame while the pool is empty.
// Keep HRESULT errors separate from the generated non-null interface conversion.
unsafe fn next_frame(pool: &Direct3D11CaptureFramePool) -> windows::core::Result<Option<Direct3D11CaptureFrame>> {
    let mut raw=std::ptr::null_mut();
    unsafe {
        (Interface::vtable(pool).TryGetNextFrame)(Interface::as_raw(pool), &mut raw).ok()?;
        Ok(if raw.is_null() { None } else { Some(Direct3D11CaptureFrame::from_raw(raw)) })
    }
}

fn run() -> Result<()> { unsafe {
    let args: Vec<_> = std::env::args().collect();
    if args.len()!=5 { return Err("Expected HWND PID birthFiletime100ns outputDirectory".into()); }
    let hwnd=HWND(args[1].parse::<usize>()? as *mut _); let pid=args[2].parse()?; let birth=args[3].parse()?;
    let out=PathBuf::from(&args[4]); std::fs::create_dir_all(&out)?;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)?;
    RoInitialize(RO_INIT_MULTITHREADED)?;
    let owner=Owner{hwnd,pid,birth,process:OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,false,pid)?};
    let (bounds, origin, dpi)=owner.geometry()?;
    if !GraphicsCaptureSession::IsSupported()? { return Err("WINDOWS_GRAPHICS_CAPTURE_UNSUPPORTED".into()); }
    let (mut device,mut context)=(None,None);
    D3D11CreateDevice(None,D3D_DRIVER_TYPE_HARDWARE,HMODULE::default(),D3D11_CREATE_DEVICE_BGRA_SUPPORT,None,D3D11_SDK_VERSION,Some(&mut device),None,Some(&mut context))?;
    let device=device.ok_or("D3D_DEVICE")?; let context=context.ok_or("D3D_CONTEXT")?;
    let dxgi: IDXGIDevice=device.cast()?;
    let adapter=dxgi.GetAdapter()?.GetDesc()?;
    let description=String::from_utf16_lossy(&adapter.Description).trim_end_matches('\0').to_string();
    let capture_device: IDirect3DDevice=CreateDirect3D11DeviceFromDXGIDevice(&dxgi)?.cast()?;
    let interop: IGraphicsCaptureItemInterop=factory::<GraphicsCaptureItem,IGraphicsCaptureItemInterop>()?;
    let item: GraphicsCaptureItem=interop.CreateForWindow(hwnd)?;
    let size=item.Size()?;
    if size.Width != bounds.right-bounds.left || size.Height != bounds.bottom-bounds.top { return Err(format!("CAPTURE_EXTENDED_BOUNDS_MISMATCH {}x{} vs {}x{}",size.Width,size.Height,bounds.right-bounds.left,bounds.bottom-bounds.top).into()); }
    let x=origin.x-bounds.left+80; let y=origin.y-bounds.top+80;
    if x<0 || y<0 || x+1280>size.Width || y+1160>size.Height { return Err("PANEL_CROP_BOUNDS".into()); }
    let crop=D3D11_BOX{left:x as u32,top:y as u32,front:0,right:x as u32+1280,bottom:y as u32+1160,back:1};
    let desc=D3D11_TEXTURE2D_DESC{Width:1280,Height:1160,MipLevels:1,ArraySize:1,Format:DXGI_FORMAT_B8G8R8A8_UNORM,SampleDesc:DXGI_SAMPLE_DESC{Count:1,Quality:0},Usage:D3D11_USAGE_STAGING,BindFlags:0,CPUAccessFlags:D3D11_CPU_ACCESS_READ.0 as u32,MiscFlags:0};
    let mut staging=None;device.CreateTexture2D(&desc,None,Some(&mut staging))?;let staging=staging.ok_or("STAGING_TEXTURE")?;
    let pool=Direct3D11CaptureFramePool::CreateFreeThreaded(&capture_device,DirectXPixelFormat::B8G8R8A8UIntNormalized,2,size)?;
    let session=pool.CreateCaptureSession(&item)?;
    session.SetIsCursorCaptureEnabled(false)?;
    let mut frequency=0;QueryPerformanceFrequency(&mut frequency)?;
    println!("{}",json!({"kind":"owned-window-compositor/1","stage":"ready","pid":pid,"birthFiletime100ns":birth.to_string(),"hwnd":args[1],"dpi":dpi,"contentSize":[size.Width,size.Height],"extendedBounds":[bounds.left,bounds.top,bounds.right,bounds.bottom],"clientOrigin":[origin.x,origin.y],"panelCrop":[x,y,1280,1160],"qpcFrequency":frequency.to_string(),"bridge":bridge()?,"observerAdapter":{"name":description,"vendor":adapter.VendorId,"device":adapter.DeviceId},"frameLimit":720,"framePoolBuffers":2}));
    session.StartCapture()?;
    let start=Instant::now(); let mut count=0; let mut previous=0; let mut empty_polls=0u64;
    let result=(|| -> Result<()> {
        while count<720 {
            if start.elapsed()>Duration::from_secs(90) { return Err("CAPTURE_720_FRAME_TIMEOUT".into()); }
            owner.check()?;
            let frame=match next_frame(&pool)? { Some(frame)=>frame,None=>{empty_polls+=1;std::thread::sleep(Duration::from_millis(1));continue;} };
            let frame_result=(|| -> Result<()> {
                let (now_bounds,now_origin,now_dpi)=owner.geometry()?;
                if [now_bounds.left,now_bounds.top,now_bounds.right,now_bounds.bottom] != [bounds.left,bounds.top,bounds.right,bounds.bottom] || now_origin.x!=origin.x || now_origin.y!=origin.y || now_dpi!=dpi { return Err("CAPTURE_GEOMETRY_CHANGED".into()); }
                let stamp=frame.SystemRelativeTime()?.Duration;
                if stamp<=previous { return Err("COMPOSITOR_TIMESTAMP_NOT_INCREASING".into()); }
                let content=frame.ContentSize()?; if content.Width!=size.Width || content.Height!=size.Height {return Err("CAPTURE_CONTENT_SIZE_CHANGED".into());}
                let access: IDirect3DDxgiInterfaceAccess=frame.Surface()?.cast()?;
                let texture: ID3D11Texture2D=access.GetInterface()?;
                context.CopySubresourceRegion(&staging,0,0,0,0,&texture,0,Some(&crop));
                let mut mapped=D3D11_MAPPED_SUBRESOURCE::default();context.Map(&staging,0,D3D11_MAP_READ,0,Some(&mut mapped))?;
                let mut rgb=vec![0u8;1280*1160*3];
                for row in 0..1160 { let bytes=std::slice::from_raw_parts((mapped.pData as *const u8).add(row*mapped.RowPitch as usize),1280*4);
                    for col in 0..1280 {let dst=(row*1280+col)*3;rgb[dst..dst+3].copy_from_slice(&[bytes[col*4+2],bytes[col*4+1],bytes[col*4]]);} }
                context.Unmap(&staging,0);
                let index=count+1;
                if index==1 || index==120 || index==720 { image::save_buffer(out.join(format!("panel-{index:03}.png")),&rgb,1280,1160,image::ColorType::Rgb8)?; }
                let mut row=Vec::with_capacity(1216*48*3);
                for y in 128..176 {let at=(y*1280+32)*3;row.extend_from_slice(&rgb[at..at+1216*3]);}
                let name=format!("frame-{index:03}.png");let path=out.join(&name);
                image::save_buffer(&path,&row,1216,48,image::ColorType::Rgb8)?;
                println!("{}",json!({"kind":"owned-window-compositor/1","stage":"frame","index":index,"compositorTime100ns":stamp.to_string(),"bridge":bridge()?,"path":name,"rgbSha256":format!("{:x}",Sha256::digest(&row)),"pngSha256":format!("{:x}",Sha256::digest(std::fs::read(path)?)),"contentSize":[content.Width,content.Height]}));
                previous=stamp;count=index;Ok(())
            })();
            frame.Close()?;frame_result?;
        }
        Ok(())
    })();
    session.Close()?;pool.Close()?;
    result?;
    println!("{}",json!({"kind":"owned-window-compositor/1","stage":"complete","frames":count,"warm":120,"measured":600,"emptyPolls":empty_polls,"ownerStillLive":owner.check().is_ok(),"sessionClosed":true,"poolClosed":true,"scope":"Window compositor-render timestamps and captured pixels;not physical photon or exact native-present pairing"}));
    Ok(())
} }
fn main() { if let Err(error)=run() { eprintln!("{}",json!({"kind":"owned-window-compositor/1","stage":"failed","error":error.to_string()})); std::process::exit(1); } }

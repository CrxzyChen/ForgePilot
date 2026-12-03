//! Cold selected-pipeline construction only. No per-frame polling or waits.
pub(crate) fn checked<T>(device:&wgpu::Device,operation:impl FnOnce()->Result<T,String>)->Result<T,String> {
    let oom=device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
    let internal=device.push_error_scope(wgpu::ErrorFilter::Internal);
    let validation=device.push_error_scope(wgpu::ErrorFilter::Validation);
    let result=operation();
    let errors=[pollster::block_on(validation.pop()),pollster::block_on(internal.pop()),pollster::block_on(oom.pop())];
    if let Some(error)=errors.into_iter().flatten().next() {return Err(format!("RENDER_FEATURE_PIPELINE_FAILED: {error}"));}
    result
}

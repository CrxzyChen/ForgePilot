//! Cold mobile byte-provider projection. No project, resource or save interpretation.
use ai_game_platform_api::mobile::Error;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, fs, io::{Read, Write}, path::{Component, Path, PathBuf}};

pub const MAX_FILES: usize = 4096;
pub const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
pub const MAX_PACKAGE_BYTES: u64 = 512 * 1024 * 1024;
pub const MAX_INDEX_BYTES: usize = 1024 * 1024;
#[derive(Debug)]
pub struct File {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}
pub fn relative_path(value: &str) -> Result<(), Error> {
    if value.is_empty() || value.len()>512 || value.contains(['\\',':','\0'])
        || value.starts_with('/') || value.split('/').any(|v|v.is_empty() || v=="." || v==".." || v.ends_with(['.',' ']) || v.len()>255)
        || !Path::new(value).components().all(|p|matches!(p,Component::Normal(_))) {
        return Err(Error::InvalidPath);
    }
    Ok(())
}
pub fn index(bytes: &[u8]) -> Result<Vec<File>, Error> {
    if bytes.len()>MAX_INDEX_BYTES {return Err(Error::PackageCapacity);}
    let v:Value=serde_json::from_slice(bytes).map_err(|_|Error::InvalidPackage)?;
    let object=v.as_object().ok_or(Error::InvalidPackage)?;
    if object.len()!=2 {return Err(Error::InvalidPackage);}
    let package_bytes=match v["version"].as_str() {
        Some("mobile-content-index/1")=>MAX_PACKAGE_BYTES,
        Some("mobile-content-index/2")=>768*1024*1024,
        _=>return Err(Error::InvalidPackage),
    };
    let values=v["files"].as_array().ok_or(Error::InvalidPackage)?;
    if values.is_empty() || values.len()>MAX_FILES {return Err(Error::PackageCapacity);}
    let mut files=Vec::with_capacity(values.len());let mut names=BTreeSet::new();let mut total=0u64;
    for row in values {
        if row.as_object().is_none_or(|o|o.len()!=3) {return Err(Error::InvalidPackage);}
        let path=row["path"].as_str().ok_or(Error::InvalidPath)?;relative_path(path)?;
        if !names.insert(path.to_lowercase()) {return Err(Error::InvalidPath);}
        let bytes=row["bytes"].as_u64().ok_or(Error::InvalidPackage)?;
        let sha256=row["sha256"].as_str().ok_or(Error::InvalidPackage)?;
        if sha256.len()!=64 || !sha256.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)) {return Err(Error::InvalidPackage);}
        if bytes>MAX_FILE_BYTES {return Err(Error::PackageCapacity);}
        total=total.checked_add(bytes).ok_or(Error::PackageCapacity)?;
        if total>package_bytes {return Err(Error::PackageCapacity);}
        files.push(File{path:path.into(),bytes,sha256:sha256.into()});
    }
    Ok(files)
}

fn digest(mut input: impl Read, expected: u64) -> Result<String, Error> {
    let mut hash=Sha256::new();let mut count=0u64;let mut block=[0u8;16384];
    loop {
        let n=input.read(&mut block).map_err(|_|Error::InvalidPackage)?;
        if n==0 {break;}
        count=count.checked_add(n as u64).ok_or(Error::PackageCapacity)?;
        if count>expected {return Err(Error::InvalidPackage);}
        hash.update(&block[..n]);
    }
    if count!=expected {return Err(Error::InvalidPackage);}
    Ok(format!("{:x}",hash.finalize()))
}
pub fn verify(root: &Path, files: &[File]) -> Result<(), Error> {
    if fs::symlink_metadata(root).map_err(|_|Error::InvalidPath)?.file_type().is_symlink(){return Err(Error::InvalidPath);}
    let root=root.canonicalize().map_err(|_|Error::InvalidPath)?;
    for row in files {
        relative_path(&row.path)?;
        let mut path=root.clone();
        for part in Path::new(&row.path).components() {
            path.push(part);if fs::symlink_metadata(&path).map_err(|_|Error::InvalidPath)?.file_type().is_symlink(){return Err(Error::InvalidPath);}
        }
        if !path.canonicalize().map_err(|_|Error::InvalidPath)?.starts_with(&root){return Err(Error::InvalidPath);}
        let file=fs::File::open(path).map_err(|_|Error::InvalidPackage)?;
        if file.metadata().map_err(|_|Error::InvalidPackage)?.len()!=row.bytes || digest(file,row.bytes)?!=row.sha256 {return Err(Error::InvalidPackage);}
    }
    Ok(())
}

/// At most four immutable package generations. No caller-controlled destination.
/// Interrupted staging is rejected explicitly; it is never exposed as complete.
pub fn project(
    private_cache: &Path, index_bytes: &[u8],
    mut open: impl FnMut(&str) -> Result<Box<dyn Read>, Error>,
) -> Result<PathBuf, Error> {
    let files=index(index_bytes)?;
    fs::create_dir_all(private_cache).map_err(|_|Error::PermissionDenied)?;
    if fs::symlink_metadata(private_cache).map_err(|_|Error::InvalidPath)?.file_type().is_symlink(){return Err(Error::InvalidPath);}
    let private_cache=private_cache.canonicalize().map_err(|_|Error::InvalidPath)?;
    let generation=format!("{:x}",Sha256::digest(index_bytes));
    let root=private_cache.join(&generation);
    if root.exists() {verify(&root,&files)?;return Ok(root);}
    if fs::read_dir(&private_cache).map_err(|_|Error::InvalidPath)?.count()>=4 {return Err(Error::PackageCapacity);}
    let staged=private_cache.join(format!("{generation}.staging"));
    fs::create_dir(&staged).map_err(|_|Error::InvalidPath)?;
    for row in &files {
        let path=staged.join(&row.path);
        fs::create_dir_all(path.parent().ok_or(Error::InvalidPath)?).map_err(|_|Error::PermissionDenied)?;
        let mut output=fs::OpenOptions::new().create_new(true).write(true).open(&path).map_err(|_|Error::PermissionDenied)?;
        let mut input=open(&row.path)?.take(row.bytes+1);
        let count=std::io::copy(&mut input,&mut output).map_err(|_|Error::InvalidPackage)?;
        if count!=row.bytes {return Err(Error::InvalidPackage);}
        output.flush().map_err(|_|Error::PermissionDenied)?;
    }
    verify(&staged,&files)?;
    fs::rename(staged,&root).map_err(|_|Error::PermissionDenied)?;
    Ok(root)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mobile_content_versions_keep_separate_aggregate_limits() {
        for (version,blocks,valid) in [
            ("mobile-content-index/1",8,true), ("mobile-content-index/1",9,false),
            ("mobile-content-index/2",12,true), ("mobile-content-index/2",13,false),
            ("mobile-content-index/3",1,false),
        ] {
            let rows=(0..blocks).map(|i|serde_json::json!({"path":format!("asset/{i}"),"bytes":MAX_FILE_BYTES,"sha256":"0".repeat(64)})).collect::<Vec<_>>();
            let data=serde_json::to_vec(&serde_json::json!({"version":version,"files":rows})).unwrap();
            assert_eq!(index(&data).is_ok(),valid,"{version}: {blocks} blocks");
        }
    }
    #[test]
    fn mobile_byte_projection_rejects_escape_and_corrupt_content() {
        for path in ["../escape","/absolute","a/../b","a\\b","C:/a","a//b","a/./b",""] {assert!(relative_path(path).is_err(),"{path}");}
        let bytes=b"hello";let description=serde_json::json!({"version":"mobile-content-index/1","files":[{"path":"data/value","bytes":5,"sha256":format!("{:x}",Sha256::digest(bytes))}]});
        let description=serde_json::to_vec(&description).unwrap();
        let root=std::env::temp_dir().join(format!("aigame-mobile-projection-{}-{}",std::process::id(),crate::files::SERIAL.fetch_add(1,std::sync::atomic::Ordering::Relaxed)));
        let content=project(&root,&description,|_|Ok(Box::new(std::io::Cursor::new(bytes.to_vec())))).unwrap();
        assert_eq!(fs::read(content.join("data/value")).unwrap(),bytes);
        assert_eq!(project(&root,&description,|_|panic!("reuse verified projection")).unwrap(),content);
        fs::write(content.join("data/value"),b"wrong").unwrap();assert_eq!(verify(&content,&index(&description).unwrap()),Err(Error::InvalidPackage));
        fs::remove_dir_all(root).unwrap();
    }
}

// Appended to the isolated decoder module; uses that module's bounds and fail().
export type PreparedPoseInflation = Readonly<{ version: 'prepared-pose-inflation/1' }>;
type InflationResult = {
  encoded: unknown;
  bytes: unknown;
  values?: ArrayBuffer;
};
const preparedInflations = new WeakMap<PreparedPoseInflation, InflationResult>();
export function prepareCommittedPoseInflation(value: unknown): Promise<PreparedPoseInflation> {
  const token: PreparedPoseInflation = Object.freeze({version:'prepared-pose-inflation/1'});
  const wire = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const result: InflationResult = {encoded:wire.valuesBase64,bytes:wire.rawBytes};
  const done = (values?: ArrayBuffer) => {
    if(values)result.values=values;
    preparedInflations.set(token,result);
    return token;
  };
  // Speculation never changes the original validation/error precedence:
  // all errors are retained until the original consuming decoder reaches inflate.
  if(!Number.isSafeInteger(result.bytes)||(result.bytes as number)<=0||(result.bytes as number)>maxRawBytes
    ||typeof result.encoded!=='string'||result.encoded.length>maxBase64Chars
    ||result.encoded.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/u.test(result.encoded))
    return Promise.resolve(done());
  const compressed=Buffer.from(result.encoded,'base64');
  if(compressed.toString('base64')!==result.encoded)return Promise.resolve(done());
  return new Promise(resolve=>{
    try {
      inflateRaw(compressed,{maxOutputLength:result.bytes as number,info:true},(error,output)=>{
        if(error){resolve(done());return;}
        try {
          const inflated=output as unknown as {buffer:Buffer<ArrayBuffer>;engine:{bytesWritten:number}};
          if(inflated.engine.bytesWritten!==compressed.length||inflated.buffer.length!==result.bytes)
            {resolve(done());return;}
          const values=inflated.buffer.buffer.slice(inflated.buffer.byteOffset,inflated.buffer.byteOffset+inflated.buffer.byteLength);
          resolve(done(values));
        }catch{resolve(done());}
      });
    }catch{resolve(done());}
  });
}
function consumePreparedPoseInflation(token:PreparedPoseInflation,wire:Record<string,unknown>):ArrayBuffer{
  const result=preparedInflations.get(token);
  preparedInflations.delete(token);
  if(!result||result.encoded!==wire.valuesBase64||result.bytes!==wire.rawBytes||!result.values)fail();
  return result.values;
}

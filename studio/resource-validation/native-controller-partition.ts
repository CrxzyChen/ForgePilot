/** Explicit cold content layouts; never infer a reduced topology from a subset. */
export function nativeControllerPartition(version:unknown,parts:number):{corners:384|1536;total:1536}{
  if(version==='native-controller-resources/1'&&parts===4)return{corners:384,total:1536};
  if(version==='native-controller-resources/2'&&(parts===1||parts===4))return{corners:parts===1?1536:384,total:1536};
  throw Error('NATIVE_CONTROLLER_PARTITION_INVALID');
}

export const AUDIO_ROUTING_TYPE_FIXTURE=`
export function routingTypes(bus:import('@aigame/sdk').GameAudioRoutingBus, listener:import('@aigame/sdk').GameAudioStereoListener){
  const target:import('@aigame/sdk').SemanticId|''=bus.send;void target;
  // @ts-expect-error Native bus indices are never exposed.
  bus.send=3;
  // @ts-expect-error Advanced spatial models require another explicit contract.
  listener.spatialModel='hrtf';
  // @ts-expect-error DSP handles do not cross the SDK.
  void bus.handle;
}
`;

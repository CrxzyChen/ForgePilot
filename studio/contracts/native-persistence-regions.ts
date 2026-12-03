export type NativePersistenceRegions = {
  version: 'native-persistence-regions/1';
  regions: { id: string; roots: string[]; requires: string[] }[];
};

/** Immutable source selection; logical entities remain independently resident. */
export type NativePhysicsResidencySource = {
  version: "native-physics-residency/1";
  focus: string;
  radius: number;
  max_resident_bodies: number;
  cells: { id: string; bodies: string[]; requires: string[] }[];
  pinned: string[];
};

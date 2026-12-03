/** Cold semantic membership; live mode and solver state belong to Physics Server. */
export type PhysicsAssembly = {
  id:string;
  kind:'ragdoll'|'soft_lattice';
  bodies:string[];
  joints:string[];
  initial_mode:'driven'|'simulated';
};

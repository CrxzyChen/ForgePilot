/** Versioned, semantic source DTOs. No backend handles or mutable solver state. */
export type PhysicsPrimitive = {kind:'ball';radius:number}|{kind:'box';half_extents:number[]}|{kind:'capsule';radius:number;half_height:number};
export type PhysicsPart = {id:string;position:number[];orientation:{kind:'angle';radians:number}|{kind:'quaternion';xyzw:number[]};shape:PhysicsPrimitive};
export type PhysicsJoint = {id:string;body1:string;body2:string;frame1:{position:number[];rotation:number[]};frame2:{position:number[];rotation:number[]};kind:{type:'fixed'}|{type:'hinge';limits?:[number,number]|null}|{type:'distance';length:number}|{type:'spherical'}|{type:'spring';length:number;stiffness:number;damping:number};contacts_enabled:boolean};
export type PhysicsConstraints = {compounds:Array<{body:string;parts:PhysicsPart[]}>;joints:PhysicsJoint[]};

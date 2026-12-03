/** Explicit networking subset. Endpoints, roles and credentials are Host inputs. */
export type NetworkValue = number | boolean | string;
export type NetworkField = { id: string; kind: 'number' | 'boolean' | 'text'; initial: NetworkValue };
export type NetworkDefinition = {
  version: 'network-session/1'; authority_system: string; client_system: string;
  fields: NetworkField[]; intents: NetworkField[];
};

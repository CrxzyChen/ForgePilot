/** JSON schema data; absent object properties are allowed, executable values are not. */
export type SchemaJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly SchemaJsonValue[]
  | { [key: string]: SchemaJsonValue | undefined };

export type JsonSchemaDocument = { [key: string]: SchemaJsonValue | undefined };

const id = { type: 'string', minLength: 1, maxLength: 256 };
const scalar = { type: 'number', minimum: -1e9, maximum: 1e9 };
const pair = (minimum: number) => ({
  type: 'array',
  minItems: 2,
  maxItems: 2,
  items: { type: 'number', minimum, maximum: 1e9 },
});
const schema = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const event = {
  oneOf: [
    schema({ type: { const: 'blur' } }),
    schema({
      type: { enum: ['pointer_down', 'pointer_up'] },
      point: pair(-1e9),
    }),
    schema({
      type: { const: 'wheel' },
      point: pair(-1e9),
      delta: scalar,
      unit: { enum: [0, 1, 2] },
    }),
    schema({
      type: { const: 'key_down' },
      key: { enum: ['tab', 'enter', 'space'] },
      shift: { type: 'boolean' },
    }),
    schema({
      type: { const: 'key_up' },
      key: { enum: ['tab', 'enter', 'space'] },
    }),
  ],
};
export const NATIVE_UI_TOOLS = [
  {name:'runtime.ui.current',description:'Read the current UI view token and source receipt, or null when no UI is open. Does not open or replace the Game view.',inputSchema:schema({}),annotations:{readOnlyHint:true,destructiveHint:false}},
  {
    name: 'runtime.ui.documents',
    description:
      'Read the active native game session UI catalog with semantic document IDs and frozen source hashes. Does not reload files or establish Player/guest SDK support.',
    inputSchema: schema({}),
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'runtime.ui.open_document',
    description:
      'Open UI by semantic ID from the active game session catalog. Rejects changed source bytes before starting a UI process; native kernel validates nodes/layout. Catalog /2 enables explicit button-to-number-action bindings delivered once via inputEvents(). Catalog /1 has no gameplay bindings. Replaces previous UI; does not mount a view.',
    inputSchema: schema({ id, viewport: pair(0) }),
  },
  {
    name: 'runtime.ui.open',
    description:
      'Open a project-relative native-ui-document/1 JSON source in an already started native Studio runtime. Replaces the previous UI session and returns its semantic token and source receipt. Viewport is logical pixels. This controls a UI session only: it does not mount a Workbench view, bind gameplay actions, edit files or establish Player support.',
    inputSchema: schema({ source: id, viewport: pair(0) }),
  },
  {
    name: 'runtime.ui.snapshot',
    description:
      'Read bounded UI geometry, text, focus and work counters for the current token (at most 4096 nodes). A snapshot is structured evidence, not proof of a displayed frame.',
    inputSchema: schema({ token: id }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'runtime.ui.patch',
    description: 'Change text, visibility or enabled state of one semantic UI node in the current token. Native validation is atomic; returns only affected nodes and current focus without relayout. This changes transient presentation, not source files or deterministic gameplay; subscribed Studio views receive bounded updates automatically. Does not establish guest SDK support.',
    inputSchema: schema({token:id,node:id,fields:{type:'object',properties:{text:{type:'string',maxLength:65536},visible:{type:'boolean'},enabled:{type:'boolean'}},minProperties:1,additionalProperties:false}}),
  },
  {
    name: 'runtime.ui.input',
    description:
      'Route one ordered logical UI input and return consumption, semantic activation and focus. Coordinates are logical pixels; wheel unit 0 is pixels, 1 lines, 2 pages. Catalog /2 bound activation queues one value=1 event for inputEvents(); source-preview sessions do not dispatch gameplay. Queue overload rejects without automatic retry. This does not synthesize OS input. Old tokens reject.',
    inputSchema: schema({ token: id, event }),
  },
  {
    name: 'runtime.ui.resize',
    description:
      'Set logical UI viewport dimensions and return updated projection only when changed. Requires the current UI token.',
    inputSchema: schema({ token: id, viewport: pair(0) }),
  },
  {
    name: 'runtime.ui.scroll',
    description:
      'Set vertical offset of a semantic clipping panel, clamped to its content range. Returns changed projection; requires the current UI token.',
    inputSchema: schema({
      token: id,
      node: id,
      offset: { type: 'number', minimum: 0, maximum: 1e9 },
    }),
  },
  {
    name: 'runtime.ui.close',
    description:
      'Close the token-bound UI session and await cleanup. A stale token cannot close replacement UI. Does not stop gameplay or edit project files.',
    inputSchema: schema({ token: id }),
  },
];

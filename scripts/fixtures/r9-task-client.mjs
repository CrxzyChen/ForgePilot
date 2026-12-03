import { connectTaskClient } from '../../studio/tasks/index.ts';
const send = (message) => {
  if (process.connected) process.send(message);
};
const errorValue = (error) => ({
  code: error.code ?? 'TASK_CLIENT_ERROR',
  message: error.message ?? String(error),
  details: error.details,
});
const client = await connectTaskClient(process.argv[2], process.argv[3]);
send({ type: 'ready' });
process.on('message', async (message) => {
  try {
    let value;
    if (message.type === 'submit') {
      const task = await client.submit(message.request, message.payload, {
        onProgress: (progress) =>
          send({
            type: 'progress',
            requestId: message.request.requestId,
            progress,
          }),
      });
      send({ type: 'reply', call: message.call, value: { id: task.id } });
      void task.result.then(
        (value) =>
          send({
            type: 'result',
            id: task.id,
            ok: true,
            value: message.summaryOnly ? { completed: true } : value,
          }),
        (error) =>
          send({
            type: 'result',
            id: task.id,
            ok: false,
            error: errorValue(error),
          }),
      );
      void task.closed.then(
        () => send({ type: 'released', id: task.id, ok: true }),
        (error) =>
          send({
            type: 'released',
            id: task.id,
            ok: false,
            error: errorValue(error),
          }),
      );
      return;
    }
    if (message.type === 'cancel')
      value = { cancelled: await client.cancel(message.id) };
    else if (message.type === 'ping') {
      await client.ping();
      value = 'pong';
    } else if (message.type === 'invalidate') {
      await client.invalidate(message.projectId, message.generation);
      value = null;
    } else throw Error('Unknown fixture operation');
    send({ type: 'reply', call: message.call, value });
  } catch (error) {
    send({ type: 'reply', call: message.call, error: errorValue(error) });
  }
});
process.on('disconnect', () => client.close());
void client.closed.then(() => {
  send({ type: 'closed' });
  if (process.connected) process.disconnect();
});

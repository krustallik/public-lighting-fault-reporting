let lastWork: Promise<unknown> = Promise.resolve();

/** Work with stored attachments runs one after another, also when another form has opened meanwhile. */
export function inAttachmentQueue<T>(work: () => Promise<T>): Promise<T> {
  const result = lastWork.then(work);
  lastWork = result.catch(() => undefined);
  return result;
}

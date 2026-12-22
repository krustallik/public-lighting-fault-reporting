import { describe, expect, it } from 'vitest';
import { inAttachmentQueue } from '@/pages/ReportFormPage/attachmentQueue';

describe('work with stored attachments', () => {
  it('starts only after the work before it has ended', async () => {
    const steps: string[] = [];
    let finishFirst!: () => void;
    const first = inAttachmentQueue(async () => {
      steps.push('first starts');
      await new Promise<void>((resolve) => {
        finishFirst = resolve;
      });
      steps.push('first ends');
    });
    const second = inAttachmentQueue(async () => {
      steps.push('second starts');
    });

    await Promise.resolve();
    expect(steps).toEqual(['first starts']);
    finishFirst();
    await Promise.all([first, second]);
    expect(steps).toEqual(['first starts', 'first ends', 'second starts']);
  });

  it('goes on after a failure and reports it to its own caller', async () => {
    const failing = inAttachmentQueue(() => Promise.reject(new Error('storage is full')));
    const next = inAttachmentQueue(() => Promise.resolve('done'));
    await expect(failing).rejects.toThrow('storage is full');
    await expect(next).resolves.toBe('done');
  });
});

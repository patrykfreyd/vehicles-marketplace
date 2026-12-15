import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { renderReply } from './draft-reply.service';
import { resizeMessageImage } from './conversations.service';

describe('message photos', () => {
  it('converts a large PNG to a resized JPEG', async () => {
    const buffer = await sharp({
      create: { width: 2000, height: 800, channels: 4, background: '#ff000080' },
    })
      .png()
      .toBuffer();
    const output = await resizeMessageImage({
      buffer,
      mimetype: 'image/png',
    } as Express.Multer.File);
    expect(await sharp(output).metadata()).toMatchObject({
      format: 'jpeg',
      width: 1600,
      height: 640,
    });
  });

  it('rejects an SVG supplied as a JPEG', async () => {
    const buffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    await expect(
      resizeMessageImage({ buffer, mimetype: 'image/jpeg' } as Express.Multer.File),
    ).rejects.toThrow('Choose a valid');
  });
});

describe('grounded reply rendering', () => {
  it('drops fabricated fact IDs and returns an uncertain reply when heated seats are absent', () => {
    const facts = { equipment0: 'Equipment: Manual air conditioning' };
    const reply = renderReply(facts, ['heatedSeats', 'Equipment: Heated seats', '__proto__']);
    expect(reply).toContain('I’ll need to check');
    expect(reply.toLowerCase()).not.toContain('heated seats');
    expect(renderReply(facts, ['equipment0', 'equipment0'])).toContain(facts.equipment0);
  });
});
